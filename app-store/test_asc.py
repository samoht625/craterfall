"""Runs asc.py against an in-memory stand-in for App Store Connect."""

import base64
import contextlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import asc  # noqa: E402

APP, OLD, OTHER = "1000000002", "1000000001", "1000000003"
TESTER = "tester@example.com"
SECRETS = {"ASC_REVIEW_EMAIL": "owner@example.com", "ASC_REVIEW_PHONE": "+1 415 555 0199"}
SHARED = {"contactFirstName": "Sam", "contactLastName": "Shared", "contactEmail": "shared@example.com",
          "contactPhone": "+1 415 555 0123", "demoAccountPassword": "918273", "notes": "other notes"}


class Refuse(Exception):
    def __init__(self, status, code="NOT_FOUND", detail="nope", associated=None):
        error = {"code": code, "detail": detail}
        if associated:
            error["meta"] = {"associatedErrors": associated}
        self.status, self.body = status, {"errors": [error]}


def res(kind, ident, rels=None, **attributes):
    return {"type": kind, "id": ident, "attributes": attributes, "relationships": rels or {}}


def build(number, state="VALID", uploaded="2026-12-29T20:30:00-08:00"):
    return res("builds", f"b{number}", version=str(number), processingState=state, uploadedDate=uploaded,
               expired=False, usesNonExemptEncryption=False, buildAudienceType="APP_STORE_ELIGIBLE")


class FakeStore:
    def __init__(self):
        self.writes, self.count = [], 0
        self.db = {}
        self.lists = {k: [] for k in ("appInfoLocalizations", "appStoreVersionLocalizations",
                                      "appScreenshotSets", "reviewSubmissions", "reviewSubmissionItems")}
        self.shots = {}
        self.prices = None
        self.territories = None
        self.builds = [build(1)]
        self.privacy = True
        self.reject_review = False
        self.add(res("apps", APP, bundleId="site.tido.craterfall", primaryLocale="en-US"))
        self.add(res("apps", OLD, bundleId="example.old", name="Craterfall"))
        self.add(res("apps", OTHER, bundleId="app.setdaily.ios", name="Set Daily"))
        self.apps = [OLD, OTHER, APP]
        self.add(res("appInfos", "oi1", state="PREPARE_FOR_SUBMISSION"))
        self.add(res("appInfoLocalizations", "ol1", locale="en-US", name="Craterfall"))
        self.add(res("appInfoLocalizations", "sl1", locale="en-US", name="Set Daily"))
        self.add(res("betaTesters", "t1", email=TESTER, firstName="Tess", lastName="Ter"))
        self.bundles = []
        self.groups = [res("betaGroups", "g0", {"app": asc.ref("apps", OLD)}, name="Internal", isInternalGroup=True),
                       res("betaGroups", "g9", {"app": asc.ref("apps", OLD)}, name="Public", isInternalGroup=False)]
        self.members = {"g0": [TESTER], "g9": ["stranger@example.com"]}
        self.tester_exists = False
        self.add(res("appStoreVersions", "v1", versionString="1.0", appVersionState="PREPARE_FOR_SUBMISSION"))
        self.add(res("appInfos", "i1", state="PREPARE_FOR_SUBMISSION", appStoreAgeRating=None))
        self.add(res("ageRatingDeclarations", "a1", contests=None, kidsAgeBand=None))
        self.add(res("appInfoLocalizations", "l1", locale="en-US", name="Craterfall"))
        self.lists["appInfoLocalizations"].append("l1")
        self.add(res("appStoreVersionLocalizations", "l2", locale="en-US"))
        self.lists["appStoreVersionLocalizations"].append("l2")

    def add(self, r):
        self.db[r["id"]] = r
        return r

    def handle(self, method, path, query, body):
        if method != "GET":
            self.writes.append((method, path, body))
        parts = path.strip("/").split("/")[1:]
        kind, ident, sub = (parts + [None, None])[:3]
        data = (body or {}).get("data")

        if method == "POST" and sub == "relationships":
            self.members[ident] += [self.db[d["id"]]["attributes"]["email"] for d in data]
            return None
        if method == "POST":
            return {"data": self.create(kind, data, body.get("included", []))}
        if method == "DELETE":
            for shots in self.shots.values():
                if ident in shots:
                    shots.remove(ident)
            return None
        if method == "PATCH":
            return self.patch(kind, ident, sub, data)

        if kind == "apps" and ident is None:
            wanted = (query.get("filter[bundleId]") or [""])[0]
            return {"data": [self.db[a] for a in self.apps if self.db[a]["attributes"]["bundleId"].startswith(wanted)]}
        if kind == "bundleIds":
            return {"data": self.bundles}
        if kind == "betaGroups" and ident is None:
            return {"data": [g for g in self.groups if asc.related(g, "app") in query["filter[app]"]]}
        if sub == "betaTesters":
            return {"data": [res("betaTesters", "t1" if e == TESTER else e, email=e, firstName="Tess")
                             for e in self.members[ident]]}
        if ident == OLD and sub == "appInfos":
            return {"data": [self.db["oi1"]]}
        if ident == "oi1" and sub == "appInfoLocalizations":
            return {"data": [self.db["ol1"]]}
        if ident == OTHER and sub == "appStoreVersions":
            return {"data": [res("appStoreVersions", "sv1", createdDate="2026-12-29")]}
        if ident == "sv1" and sub == "appStoreReviewDetail":
            return {"data": res("appStoreReviewDetails", "srd", **SHARED)}
        if kind == "builds":
            return {"data": self.builds}
        if kind == "territories":
            return {"data": [res("territories", t) for t in ("USA", "CHN", "FRA", "VNM")]}
        if sub is None:
            return {"data": self.db[ident]}
        if sub == "appStoreVersions":
            return {"data": [self.db["v1"]]}
        if sub == "appInfos":
            return {"data": [self.db["i1"]]}
        if sub == "ageRatingDeclaration":
            return {"data": self.db["a1"]}
        if sub == "territoryAgeRatings":
            return {"data": [res("territoryAgeRatings", "t", {"territory": asc.ref("territories", "USA")},
                                 appStoreAgeRating="THIRTEEN_PLUS")]}
        if sub in self.lists:
            found = [self.db[i] for i in self.lists[sub]]
            wanted = query.get("filter[screenshotDisplayType]")
            return {"data": [r for r in found if not wanted or r["attributes"]["screenshotDisplayType"] in wanted]}
        if sub == "items":
            return {"data": [self.db[i] for i in self.lists["reviewSubmissionItems"]]}
        if sub == "appPriceSchedule":
            return {"data": res("appPriceSchedules", "ps")}
        if sub == "manualPrices":
            if not self.prices:
                raise Refuse(404)
            return {"data": [res("appPrices", "p", {"appPricePoint": asc.ref("appPricePoints", self.prices)})],
                    "included": [res("appPricePoints", "free", customerPrice="0.0")]}
        if sub == "appPricePoints":
            return {"data": [res("appPricePoints", "paid", customerPrice="0.99"),
                             res("appPricePoints", "free", customerPrice="0.0")]}
        if sub == "appAvailabilityV2":
            if self.territories is None:
                raise Refuse(404)
            return {"data": res("appAvailabilities", "av", availableInNewTerritories=True)}
        if sub == "territoryAvailabilities":
            return {"data": [self.db[t] for t in self.territories]}
        if sub == "appStoreReviewDetail":
            return {"data": self.db.get("rd")}
        if sub == "appScreenshots":
            return {"data": [self.db[s] for s in self.shots[ident]]}
        if sub == "build":
            attached = asc.related(self.db[ident], "build")
            return {"data": next((b for b in self.builds if b["id"] == attached), None)}
        raise AssertionError(path)

    def create(self, kind, data, included):
        self.count += 1
        ident = f"n{self.count}"
        attributes, rels = data.get("attributes", {}), data.get("relationships", {})
        if kind == "bundleIds":
            self.bundles.append(res(kind, ident, **attributes))
        elif kind == "betaGroups":
            self.groups.append(res(kind, ident, rels, **attributes))
            self.members[ident] = []
        elif kind == "betaTesters":
            if self.tester_exists:
                raise Refuse(409, "ENTITY_ERROR", f"{attributes['email']} exists")
            self.members[rels["betaGroups"]["data"][0]["id"]].append(attributes["email"])
        elif kind == "appPriceSchedules":
            self.prices = asc.related(included[0], "appPricePoint")
        elif kind == "appAvailabilities":
            self.territories = []
            for item in included:
                t = "ta-" + asc.related(item, "territory")
                self.add(res("territoryAvailabilities", t, item["relationships"],
                             contentStatuses=["AVAILABLE_FOR_SALE_UNRELEASED_APP"], **item["attributes"]))
                self.territories.append(t)
        elif kind == "appStoreReviewDetails":
            if self.reject_review:
                raise Refuse(409, "ENTITY_ERROR.ATTRIBUTE.INVALID", "bad phone 4155550199 and demo")
            ident = "rd"
        elif kind == "appScreenshotSets":
            self.shots[ident] = []
        elif kind == "appScreenshots":
            self.shots[asc.related(data, "appScreenshotSet")].append(ident)
            attributes = {**attributes, "assetDeliveryState": {"state": "AWAITING_UPLOAD"},
                          "uploadOperations": [{"method": "PUT", "url": f"{self.base}/upload/{ident}",
                                                "offset": 0, "length": attributes["fileSize"],
                                                "requestHeaders": [{"name": "Content-Type", "value": "image/png"}]}]}
        elif kind == "reviewSubmissions":
            attributes = {**attributes, "state": "READY_FOR_REVIEW"}
        elif kind == "reviewSubmissionItems":
            if not self.privacy:
                raise Refuse(409, "STATE_ERROR.ENTITY_STATE_INVALID", "not reviewable", {
                    f"/v1/apps/{APP}": [{"code": "STATE_ERROR.APP_DATA_USAGES_REQUIRED",
                                         "detail": "You must have published answers"}]})
            attributes = {"state": "READY_FOR_REVIEW"}
            self.db["v1"]["attributes"]["appVersionState"] = "READY_FOR_REVIEW"
        if kind in self.lists:
            self.lists[kind].append(ident)
        return self.add(res(kind, ident, rels, **attributes))

    def patch(self, kind, ident, sub, data):
        if sub == "relationships":
            if isinstance(data, list):
                self.shots[ident] = [d["id"] for d in data]
            else:
                self.db[ident]["relationships"]["build"] = {"data": data}
            return None
        r = self.db[ident]
        attributes = data.get("attributes", {})
        if kind == "appStoreReviewDetails" and self.reject_review:
            raise Refuse(409, "ENTITY_ERROR.ATTRIBUTE.INVALID", "bad")
        r["attributes"].update(attributes)
        r["relationships"].update(data.get("relationships", {}))
        if kind == "ageRatingDeclarations":
            self.db["i1"]["attributes"]["appStoreAgeRating"] = "THIRTEEN_PLUS"
        if kind == "appScreenshots":
            r["attributes"]["assetDeliveryState"] = {"state": "COMPLETE"}
        if kind == "reviewSubmissions":
            r["attributes"]["state"] = "WAITING_FOR_REVIEW"
            self.db["v1"]["attributes"]["appVersionState"] = "WAITING_FOR_REVIEW"
        return {"data": r}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def serve(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        url = urlsplit(self.path)
        status, out = 200, None
        if url.path.startswith("/upload/"):
            assert "Authorization" not in self.headers
        else:
            try:
                out = self.server.store.handle(self.command, url.path, parse_qs(url.query),
                                               json.loads(raw) if raw else None)
                status = 200 if out else 204
            except Refuse as err:
                status, out = err.status, err.body
        payload = json.dumps(out).encode() if out else b""
        self.send_response(status)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = serve


class AscTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as tmp:
            key = f"{tmp}/key.p8"
            subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256",
                            "-out", key], check=True, capture_output=True)
            cls.key = base64.b64encode(Path(key).read_bytes()).decode()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.store = self.server.store = FakeStore()
        self.store.base = self.base
        original = asc.Client.__init__.__defaults__
        asc.Client.__init__.__defaults__ = (self.base, lambda _: None)
        self.addCleanup(setattr, asc.Client.__init__, "__defaults__", original)
        env = {"ASC_API_KEY_ID": "KEYID12345", "ASC_API_ISSUER_ID": "issuer-uuid",
               "ASC_API_KEY_P8_BASE64": self.key, "GITHUB_STEP_SUMMARY": "", **dict.fromkeys(SECRETS, "")}
        saved_retired, asc.RETIRED_APP = asc.RETIRED_APP, asc.fingerprint(OLD)
        self.addCleanup(setattr, asc, "RETIRED_APP", saved_retired)
        saved = dict(os.environ)
        os.environ.update(env)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(saved)))

    def run_mode(self, *argv):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = asc.main(list(argv))
        text = out.getvalue()
        for secret in [*SECRETS.values(), SHARED["contactEmail"], SHARED["contactPhone"], TESTER,
                        "KEYID12345", "issuer-uuid", "4155550199"]:
            self.assertNotIn(secret, text)
        return code, text

    def attached(self):
        return asc.related(self.store.db["v1"], "build")

    def test_setup_before_and_after_the_record_exists(self):
        db = self.store.db
        self.store.apps.remove(APP)
        code, text = self.run_mode("setup")
        self.assertEqual(code, 0, text)
        self.assertEqual([b["attributes"]["identifier"] for b in self.store.bundles], ["site.tido.craterfall"])
        self.assertEqual(self.store.bundles[0]["attributes"]["name"], "Craterfall")
        self.assertEqual(db["ol1"]["attributes"]["name"], f"Retired Build {OLD}")
        self.assertEqual(db["sl1"]["attributes"]["name"], "Set Daily")
        self.assertIn("No App Store Connect app record", text)
        self.assertEqual(self.run_mode("fill")[0], 1)

        self.store.writes.clear()
        self.assertEqual(self.run_mode("setup")[0], 0)
        self.assertEqual(self.store.writes, [])

        self.store.apps.append(APP)
        code, text = self.run_mode("setup")
        self.assertEqual(code, 0, text)
        group = next(g for g in self.store.groups if asc.related(g, "app") == APP)
        self.assertEqual(group["attributes"], {"name": "Internal", "isInternalGroup": True,
                                               "hasAccessToAllBuilds": True})
        self.assertEqual(self.store.members[group["id"]], [TESTER])

        self.store.writes.clear()
        code, text = self.run_mode("setup")
        self.assertEqual(code, 0, text)
        self.assertEqual(self.store.writes, [])

    def test_setup_links_an_existing_tester(self):
        self.store.tester_exists = True
        code, text = self.run_mode("setup")
        self.assertEqual(code, 0, text)
        self.assertEqual(list(self.store.members.values())[-1], [TESTER])

    def test_fill_is_idempotent_and_never_submits(self):
        self.store.builds = [build(1, "PROCESSING")]
        code, text = self.run_mode("fill")
        self.assertEqual(code, 0, text)
        db = self.store.db
        self.assertEqual(db["v1"]["attributes"]["versionString"], "1.0.0")
        self.assertEqual(db["v1"]["attributes"]["releaseType"], "AFTER_APPROVAL")
        self.assertEqual(db["a1"]["attributes"]["violenceCartoonOrFantasy"], "FREQUENT")
        self.assertIn("THIRTEEN_PLUS", text)
        self.assertEqual(self.store.prices, "free")
        self.assertFalse(db["ta-CHN"]["attributes"]["available"])
        self.assertFalse(db["ta-VNM"]["attributes"]["available"])
        self.assertTrue(db["ta-FRA"]["attributes"]["available"])
        review = db["rd"]["attributes"]
        self.assertEqual(review["contactEmail"], SHARED["contactEmail"])
        self.assertEqual(review["contactPhone"], SHARED["contactPhone"])
        self.assertFalse(review["demoAccountRequired"])
        self.assertNotIn("demoAccountPassword", review)
        self.assertEqual([len(s) for s in self.store.shots.values()], [6, 6])
        self.assertIsNone(self.attached())

        self.store.writes.clear()
        code, text = self.run_mode("fill")
        self.assertEqual(code, 0, text)
        self.assertEqual(self.store.writes, [])

        shots = next(iter(self.store.shots.values()))
        expected = list(shots)
        shots.reverse()
        self.store.builds = [build(1)]
        self.run_mode("fill")
        self.assertEqual(next(iter(self.store.shots.values())), expected)
        self.assertEqual(self.attached(), "b1")
        self.assertEqual(self.store.lists["reviewSubmissions"], [])

    def test_fill_disables_a_newly_excluded_territory(self):
        self.assertEqual(self.run_mode("fill")[0], 0)
        db = self.store.db
        db["ta-VNM"]["attributes"]["available"] = True
        self.store.writes.clear()
        code, text = self.run_mode("fill")
        self.assertEqual(code, 0, text)
        self.assertEqual([(method, path) for method, path, _ in self.store.writes],
                         [("PATCH", "/v1/territoryAvailabilities/ta-VNM")])
        self.assertEqual({t: db[t]["attributes"]["available"] for t in self.store.territories},
                         {"ta-USA": True, "ta-CHN": False, "ta-FRA": True, "ta-VNM": False})

    def test_secrets_override_the_shared_contact(self):
        os.environ.update(SECRETS)
        self.assertEqual(self.run_mode("fill")[0], 0)
        self.assertEqual(self.store.db["rd"]["attributes"]["contactEmail"], SECRETS["ASC_REVIEW_EMAIL"])

    def test_submit(self):
        self.store.builds = [build(1, "PROCESSING")]
        self.assertEqual(self.run_mode("fill")[0], 0)
        code, text = self.run_mode("submit")
        self.assertEqual(code, 1)
        self.assertIn("No processed build", text)
        self.assertEqual(self.run_mode("submit", "--build", "0")[0], 1)

        self.store.builds[0] = build(1)
        self.store.privacy = False
        code, text = self.run_mode("submit")
        self.assertEqual(code, 1)
        self.assertIn("APP_DATA_USAGES_REQUIRED", text)
        self.assertIn("/appPrivacy", text)

        self.store.privacy = True
        code, text = self.run_mode("submit")
        self.assertEqual(code, 0, text)
        self.assertEqual(self.attached(), "b1")
        self.assertEqual(len(self.store.lists["reviewSubmissions"]), 1)

        self.store.writes.clear()
        code, text = self.run_mode("fill-and-submit")
        self.assertEqual(code, 0, text)
        self.assertIn("Already submitted", text)
        self.assertEqual(self.store.writes, [])

    def test_failed_step_blocks_submission(self):
        self.store.reject_review = True
        code, text = self.run_mode("fill-and-submit")
        self.assertEqual(code, 1)
        self.assertTrue(re.search("FAILED Review details", text))
        self.assertEqual(len(self.store.shots), 2)
        self.assertEqual(self.store.lists["reviewSubmissions"], [])


if __name__ == "__main__":
    unittest.main()
