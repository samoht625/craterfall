# App Store listing

The listing for the Craterfall iOS app, and the script that copies it to App Store Connect through the public API.

- `metadata.json`: names, URLs, categories, age rating answers, price, availability and screenshot sets
- `description.txt` and `review-notes.txt`
- `screenshots/`: PNG or JPEG files uploaded in file name order. `APP_IPHONE_61` is the 6.3-inch iPhone size and `APP_IPAD_PRO_3GEN_129` the 13-inch iPad size.

The bundle ID and version come from `ios/Config/App.xcconfig`. The script looks the app up by that bundle ID on every run.

## Running it

Run the **App Store Connect** workflow from the Actions tab, or:

```bash
gh workflow run app-store-connect.yml -f mode=setup
gh workflow run app-store-connect.yml -f mode=fill
gh workflow run app-store-connect.yml -f mode=submit
```

| Mode | What it does |
| --- | --- |
| `setup` | Registers the bundle ID, renames the earlier app record to free the name, and creates the internal TestFlight group with the same testers. |
| `fill` | Updates the listing and attaches the newest processed build. Never submits. |
| `submit` | Attaches the build and sends the version to App Review. |
| `fill-and-submit` | Both, stopping before submission if a step failed. |

`build_number` optionally picks a build, and `wait_minutes` waits for one to finish processing.

Every mode is safe to run again and writes only what differs. `setup` also runs on its own when a push to `main` changes the app identity or this automation, and before each TestFlight upload. The run summary shows what changed, the age rating Apple calculated and any reason Apple refused the submission.

## First release

1. `setup` registers the bundle ID and frees the name.
2. Create the app record on [App Store Connect](https://appstoreconnect.apple.com/apps) with that bundle ID.
3. Run the **iOS TestFlight** workflow. It creates the TestFlight group and uploads the first build.
4. Run `fill`.
5. Publish the App Privacy answers on the website.
6. Run `submit`.

## Secrets

`ASC_API_KEY_ID`, `ASC_API_ISSUER_ID` and `ASC_API_KEY_P8_BASE64` give API access. The review contact is copied at run time from the review details of the app named in `reviewContactFrom`. The optional `ASC_REVIEW_EMAIL` and `ASC_REVIEW_PHONE` (with country code) secrets override it. This repository is public, so keep those values out of these files.

## Done on the website

The public API can't create the app record, set the App Privacy answers, declare EU trader status (under Business) or fill in App Compliance forms.

## Checking changes

```bash
python3 app-store/test_asc.py
```
