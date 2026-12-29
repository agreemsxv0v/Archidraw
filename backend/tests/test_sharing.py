from uuid import uuid4

from .conftest import PASSWORD
from .test_projects import PNG, image, project, save_project, stored_files, upload  # noqa: F401


def share(client, url):
    return client.put(f"{url}/share").json()["share_id"]


def test_anyone_with_the_link_can_look(ann, browser, project):  # noqa: F811
    url, page = project
    assert upload(ann, url, "pic").status_code == 204
    ann.put(page, json={"base_version": 0, "elements": [image("pic")]})
    assert ann.get(f"{url}/share").json() == {"share_id": None, "comments": False}

    link = f"/api/shared/{share(ann, url)}"
    visitor = browser()
    seen = visitor.get(link)
    assert seen.status_code == 200
    # Nothing about the owner, and no id that leads to the project itself.
    assert set(seen.json()) == {"name", "pages", "comments"}
    page_id = seen.json()["pages"][0]["id"]
    assert visitor.get(f"{link}/pages/{page_id}").json()["scene"]["elements"][0]["fileId"] == "pic"
    picture = visitor.get(f"{link}/files/pic")
    assert picture.content == PNG
    assert "sandbox" in picture.headers["content-security-policy"]
    assert "immutable" not in picture.headers["cache-control"]


def test_a_link_only_allows_looking(ann, browser, project):  # noqa: F811
    url, page = project
    link = f"/api/shared/{share(ann, url)}"
    visitor = browser()
    for path in (link, f"{link}/pages/{page.split('/')[-1]}", f"{link}/files/x"):
        assert visitor.put(path, json={}).status_code == 405
        assert visitor.delete(path).status_code == 405
    assert visitor.get(url).status_code == 401
    assert visitor.get(page).status_code == 401


def test_a_link_reaches_one_project_only(ann, browser, project):  # noqa: F811
    other, other_page = uuid4(), {"id": str(uuid4()), "name": "Secret"}
    save_project(ann, other, pages=[other_page])
    upload(ann, f"/api/projects/{other}", "secret")
    link = f"/api/shared/{share(ann, project[0])}"
    assert browser().get(f"{link}/pages/{other_page['id']}").status_code == 404
    assert browser().get(f"{link}/files/secret").status_code == 404


def test_sharing_can_be_stopped(ann, browser, project):  # noqa: F811
    url, _ = project
    first = share(ann, url)
    assert share(ann, url) == first == ann.get(f"{url}/share").json()["share_id"]
    assert ann.delete(f"{url}/share").status_code == 204
    assert browser().get(f"/api/shared/{first}").status_code == 404
    second = share(ann, url)
    assert second != first
    assert browser().get(f"/api/shared/{first}").status_code == 404
    ann.delete(url)
    assert browser().get(f"/api/shared/{second}").status_code == 404


def test_only_the_owner_can_share(ann, ben, browser, project):  # noqa: F811
    for client, code in ((ben, 404), (browser(), 401)):
        assert client.get(f"{project[0]}/share").status_code == code
        assert client.put(f"{project[0]}/share").status_code == code
        assert client.delete(f"{project[0]}/share").status_code == code
    assert browser().get("/api/shared/None").status_code == 404


def test_deleting_an_account_removes_everything(ann, ben, browser, signed_up, project):  # noqa: F811
    url, _ = project
    before = stored_files()
    upload(ann, url, "pic")
    kept = uuid4()
    save_project(ben, kept)
    upload(ben, f"/api/projects/{kept}", "pic")
    assert stored_files() == before + 2
    link = share(ann, url)

    assert browser().post("/api/auth/delete", json={"password": PASSWORD}).status_code == 401
    assert ann.post("/api/auth/delete", json={"password": "wrong"}).status_code == 403
    assert ann.get(url).status_code == 200

    elsewhere = browser()
    login = {"email": "ann@example.com", "password": PASSWORD}
    assert elsewhere.post("/api/auth/login", json=login).status_code == 200
    assert ann.post("/api/auth/delete", json={"password": PASSWORD}).status_code == 204
    assert ann.get("/api/auth/me").status_code == 401
    assert elsewhere.get("/api/auth/me").status_code == 401
    assert browser().post("/api/auth/login", json=login).status_code == 401
    assert browser().get(f"/api/shared/{link}").status_code == 404
    assert stored_files() == before + 1
    assert ben.get(f"/api/projects/{kept}/files/pic").content == PNG
    # The address can be used again, starting empty.
    assert signed_up("ann@example.com").get("/api/projects").json() == []
