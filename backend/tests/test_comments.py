from uuid import uuid4

import pytest

from app.routes import comments

from .test_projects import new_page, project, save_project  # noqa: F401


@pytest.fixture
def shared(ann, project):  # noqa: F811
    url, page = project
    link = f"/api/shared/{ann.put(f'{url}/share', json={'comments': True}).json()['share_id']}"
    return url, link, page.split("/")[-1]


def say(client, link, page_id, text="Nice", name="Ben"):
    return client.post(f"{link}/comments", json={"page_id": page_id, "name": name, "text": text})


def test_visitors_and_owner_talk(ann, browser, shared):
    url, link, page_id = shared
    visitor = browser()
    assert visitor.get(link).json()["comments"] is True
    assert say(visitor, link, page_id, " Where is the cache? ").status_code == 201
    assert ann.post(f"{url}/comments", json={"page_id": page_id, "text": "Added"}).status_code == 201
    seen = visitor.get(f"{link}/comments").json()
    assert [(c["name"], c["text"], c["by_owner"]) for c in seen] == [
        ("Ben", "Where is the cache?", False),
        ("Someone", "Added", True),
    ]
    assert ann.get(f"{url}/comments").json() == seen
    assert ann.get("/api/projects").json()[0]["comments"] == 2
    assert ann.delete(f"{url}/comments/{seen[0]['id']}").status_code == 204
    assert len(visitor.get(f"{link}/comments").json()) == 1


def test_comments_are_off_until_allowed(ann, browser, project):  # noqa: F811
    url, page = project
    page_id = page.split("/")[-1]
    link = f"/api/shared/{ann.put(f'{url}/share').json()['share_id']}"
    assert say(browser(), link, page_id).status_code == 403
    assert browser().get(f"{link}/comments").status_code == 403
    assert ann.put(f"{url}/share", json={"comments": True}).json()["comments"] is True
    assert say(browser(), link, page_id).status_code == 201
    # Sharing again without saying anything about comments leaves them on.
    assert ann.put(f"{url}/share").json()["comments"] is True
    ann.put(f"{url}/share", json={"comments": False})
    assert say(browser(), link, page_id).status_code == 403
    assert len(ann.get(f"{url}/comments").json()) == 1


def test_strangers_are_kept_out(ann, ben, browser, shared):
    url, link, page_id = shared
    comment = say(browser(), link, page_id).json()
    for other in (ben, browser()):
        assert other.get(f"{url}/comments").status_code in (401, 404)
        assert other.post(f"{url}/comments", json={"page_id": page_id, "text": "x"}).status_code in (401, 404)
        assert other.delete(f"{url}/comments/{comment['id']}").status_code in (401, 404)
    # Someone else's project id doesn't reach this comment, nor this link another project's page.
    mine, my_page = uuid4(), new_page()
    save_project(ben, mine, pages=[my_page])
    assert ben.delete(f"/api/projects/{mine}/comments/{comment['id']}").status_code == 404
    assert say(browser(), link, my_page["id"]).status_code == 404
    ann.delete(f"{url}/share")
    assert say(browser(), link, page_id).status_code == 404


def test_limits(browser, shared, monkeypatch):
    _, link, page_id = shared
    for text, name in (("", "Ben"), ("  ", "Ben"), ("x" * 1001, "Ben"), ("hi", " "), ("a\0b", "Ben")):
        assert say(browser(), link, page_id, text, name).status_code == 422
    codes = [say(browser(), link, page_id).status_code for _ in range(21)]
    assert codes == [201] * 20 + [429]
    monkeypatch.setattr(comments, "MAX_COMMENTS", 20)
    comments.comment_limiter.clear()
    assert say(browser(), link, page_id).status_code == 413


def test_comments_go_with_their_page_and_project(ann, browser, shared):
    url, link, page_id = shared
    say(browser(), link, page_id)
    assert save_project(ann, url.split("/")[-1], base=1, pages=[new_page()]).status_code == 200
    assert browser().get(f"{link}/comments").json() == []
    assert ann.delete(url).status_code == 204
