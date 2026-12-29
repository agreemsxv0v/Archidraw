from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import update

from app.config import settings
from app.db import SessionLocal
from app.models import StoredFile

PNG = b"\x89PNG\r\n\x1a\nfake"


def new_page(name="Page 1"):
    return {"id": str(uuid4()), "name": name}


def save_project(client, project_id, base=0, name="Plan", pages=None):
    body = {"base_version": base, "name": name, "pages": pages or [new_page()]}
    return client.put(f"/api/projects/{project_id}", json=body)


def image(file_id, **extra):
    return {"id": "i", "type": "image", "fileId": file_id, **extra}


def upload(client, url, file_id, data=PNG, mime="image/png"):
    return client.put(f"{url}/files/{file_id}", content=data, headers={"Content-Type": mime})


def stored_files():
    folder = Path(settings.storage_dir)
    return len(list(folder.iterdir())) if folder.exists() else 0


@pytest.fixture
def project(ann):
    """The address of a project, and of its only page."""
    project_id, page = uuid4(), new_page()
    assert save_project(ann, project_id, pages=[page]).status_code == 200
    return f"/api/projects/{project_id}", f"/api/projects/{project_id}/pages/{page['id']}"


def test_create_edit_list_delete(ann):
    project_id = uuid4()
    one, two, three = new_page("One"), new_page("Two"), new_page("Three")
    created = save_project(ann, project_id, pages=[one, two]).json()
    assert created["version"] == 1
    edited = save_project(ann, project_id, 1, "Renamed", [three, one]).json()
    assert (edited["version"], edited["name"]) == (2, "Renamed")
    assert [p["name"] for p in edited["pages"]] == ["Three", "One"]
    listed = ann.get("/api/projects").json()
    assert listed == [edited] == [ann.get(f"/api/projects/{project_id}").json()]
    assert ann.get(f"/api/projects/{project_id}/pages/{two['id']}").status_code == 404
    assert ann.delete(f"/api/projects/{project_id}").status_code == 204
    assert ann.get("/api/projects").json() == []


def test_editing_the_page_list_keeps_drawings(ann, project):
    url, page_url = project
    ann.put(page_url, json={"base_version": 0, "elements": [{"id": "a"}]})
    page = ann.get(url).json()["pages"][0]
    save_project(ann, url.split("/")[-1], 1, pages=[new_page("New"), {"id": page["id"], "name": "Moved"}])
    assert ann.get(page_url).json()["scene"]["elements"] == [{"id": "a"}]


def test_drawing_comes_back_unchanged(ann, project):
    _, page_url = project
    assert ann.get(page_url).json() == {"version": 0, "scene": {"elements": [], "view": None}}
    elements = [{"id": "a", "text": 'नमस्ते 🎨 "quoted" \0 end', "x": 1.5, "nested": [[0, 0], [1, 2]]}]
    view = {"scrollX": 3, "zoom": {"value": 1}}
    saved = ann.put(page_url, json={"base_version": 0, "elements": elements, "view": view})
    assert saved.json() == {"version": 1, "missing_files": []}
    assert ann.get(page_url).json() == {"version": 1, "scene": {"elements": elements, "view": view}}


def test_odd_json_is_never_a_server_error(ann, project):
    _, page_url = project
    headers = {"Content-Type": "application/json"}
    nan = ann.put(page_url, content='{"base_version": 0, "elements": [{"x": NaN}]}', headers=headers)
    assert nan.status_code == 422
    half_emoji = '{"base_version": 0, "elements": [{"text": "\\ud83c"}]}'
    assert ann.put(page_url, content=half_emoji, headers=headers).status_code == 200
    assert ann.get(page_url).status_code == 200
    assert save_project(ann, uuid4(), name="a\0b").status_code == 422
    assert save_project(ann, uuid4(), name="\ud83c".encode("utf-8", "replace").decode()).status_code == 200


def test_stale_saves_never_overwrite(ann, project):
    url, page_url = project
    project_id = url.split("/")[-1]
    assert ann.put(page_url, json={"base_version": 0, "elements": [{"id": "new"}]}).status_code == 200
    assert ann.put(page_url, json={"base_version": 0, "elements": []}).status_code == 409
    assert ann.get(page_url).json()["scene"]["elements"] == [{"id": "new"}]
    assert save_project(ann, project_id, 0).status_code == 409
    assert save_project(ann, project_id, 7).status_code == 409


def test_simultaneous_saves_one_wins(ann, project):
    _, page_url = project
    with ThreadPoolExecutor(5) as pool:
        codes = list(
            pool.map(
                lambda i: (
                    ann.put(page_url, json={"base_version": 0, "elements": [{"id": str(i)}]}).status_code
                ),
                range(5),
            )
        )
    assert sorted(codes) == [200, 409, 409, 409, 409]


def test_bad_page_lists(ann, project):
    url, _ = project
    page = new_page()
    assert save_project(ann, uuid4(), pages=[page, page]).status_code == 422
    empty = ann.put(f"/api/projects/{uuid4()}", json={"base_version": 0, "name": "x", "pages": []})
    assert empty.status_code == 422
    taken = ann.get(url).json()["pages"][0]
    assert save_project(ann, uuid4(), pages=[{"id": taken["id"], "name": "x"}]).status_code == 409


def test_everything_needs_login(browser, project):
    url, page_url = project
    out = browser()
    page = {"base_version": 0, "elements": []}
    answers = [
        out.get("/api/projects"), out.get(url), out.delete(url), save_project(out, uuid4()),
        out.get(page_url), out.put(page_url, json=page), out.get(f"{url}/files/f"), upload(out, url, "f"),
    ]  # fmt: skip
    assert {a.status_code for a in answers} == {401}


def test_users_cannot_reach_each_other(ann, ben, project):
    url, page_url = project
    upload(ann, url, "f")
    before = ann.get(url).json()
    answers = [
        ben.get(url), ben.delete(url), save_project(ben, before["id"], 1), ben.get(page_url),
        ben.put(page_url, json={"base_version": 0, "elements": []}), ben.get(f"{url}/files/f"),
        upload(ben, url, "g"),
    ]  # fmt: skip
    assert {a.status_code for a in answers} == {404}
    assert save_project(ben, before["id"]).status_code == 409
    assert save_project(ben, uuid4(), pages=[before["pages"][0]]).status_code == 409
    # Ben's own project is no way in to Ann's page.
    own = uuid4()
    save_project(ben, own)
    assert ben.get(f"/api/projects/{own}/pages/{before['pages'][0]['id']}").status_code == 404
    assert ben.get("/api/projects").json()[0]["id"] == str(own)
    assert ann.get(url).json() == before


def test_images(ann, project):
    url, page_url = project
    elements = [image("pic-1"), image("pic-2"), image("gone", isDeleted=True)]
    body = {"base_version": 0, "elements": elements}
    assert upload(ann, url, "pic-1").status_code == 204
    assert upload(ann, url, "pic-1", b"other").status_code == 204
    assert ann.put(page_url, json=body).json()["missing_files"] == ["pic-2"]
    got = ann.get(f"{url}/files/pic-1")
    assert (got.content, got.headers["content-type"]) == (PNG, "image/png")
    assert ann.get(f"{url}/files/pic-2").status_code == 404


def test_svg_cannot_run_scripts(ann, project):
    url, _ = project
    upload(ann, url, "s", b"<svg/>", "image/svg+xml")
    headers = ann.get(f"{url}/files/s").headers
    assert "sandbox" in headers["content-security-policy"]
    assert headers["content-disposition"] == "attachment"
    assert headers["x-content-type-options"] == "nosniff"


def test_bad_uploads(ann, project, monkeypatch):
    url, _ = project
    assert upload(ann, url, "f", mime="text/html").status_code == 415
    assert upload(ann, url, "f", b"").status_code == 422
    assert upload(ann, url, "..%5Cx").status_code == 422
    monkeypatch.setattr(settings, "max_file_bytes", 5)
    assert upload(ann, url, "f").status_code == 413


def test_huge_requests_are_refused(ann, project):
    _, page_url = project
    body = b'{"a":"' + b"x" * (17 * 1024 * 1024) + b'"}'
    assert ann.put(page_url, content=body, headers={"Content-Type": "application/json"}).status_code == 413


def test_unused_images_are_cleaned_up(ann, project):
    url, page_url = project
    start = stored_files()
    for name in ("kept", "old", "recent"):
        upload(ann, url, name)
    with SessionLocal() as db:
        long_ago = datetime.now(UTC) - timedelta(days=2)
        db.execute(update(StoredFile).where(StoredFile.id != "recent").values(created_at=long_ago))
        db.commit()
    ann.put(page_url, json={"base_version": 0, "elements": [image("kept")]})
    codes = [ann.get(f"{url}/files/{name}").status_code for name in ("kept", "old", "recent")]
    assert codes == [200, 404, 200]
    assert stored_files() == start + 2
    ann.delete(url)
    assert stored_files() == start


def test_limits(ann, project, monkeypatch):
    url, page_url = project
    monkeypatch.setattr(settings, "max_projects", 1)
    assert save_project(ann, uuid4()).status_code == 413
    monkeypatch.setattr(settings, "max_user_bytes", 100)
    assert upload(ann, url, "big", b"x" * 101).status_code == 413
    big = {"base_version": 0, "elements": [{"text": "x" * 200}]}
    assert ann.put(page_url, json=big).status_code == 413
    monkeypatch.setattr(settings, "max_page_bytes", 10)
    assert "too large" in ann.put(page_url, json=big).json()["detail"]


def test_folders(ann):
    url = f"/api/projects/{uuid4()}"
    body = {"base_version": 0, "name": "Shop", "pages": [new_page()]}
    assert ann.put(url, json=body).json()["folder"] == ""
    assert ann.put(url, json=body | {"base_version": 1, "folder": " Work "}).json()["folder"] == "Work"
    # An app from before folders existed doesn't send one.
    assert ann.put(url, json=body | {"base_version": 2}).json()["folder"] == "Work"
    assert ann.get("/api/projects").json()[0]["folder"] == "Work"
    assert ann.put(url, json=body | {"base_version": 3, "folder": ""}).json()["folder"] == ""
    assert ann.put(url, json=body | {"base_version": 4, "folder": "x" * 61}).status_code == 422
