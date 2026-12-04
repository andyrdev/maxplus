# Max+ Kids build

An unofficial, modified build of [Max+](https://github.com/junioraww/maxplus)
with channels hidden. Groups and private chats work as usual. A channel post
forwarded into a chat can still be read, but nothing leads into the channel.

The change lives on the `kids` branch as a few commits on top of upstream.
The channel rule is in `src/lib/kids/channelBlock.js`; upstream files only
call into it through one-line hooks.

Known limits:

- On Android, a background notification from a channel the account follows
  can still show a preview of the post. Tapping it does nothing.
- This hides channels in the app. It does not stop someone installing a
  different app.

## Updating

Run this from the repository, on the `kids` branch, with nothing uncommitted:

```
kids/update
```

It downloads the latest upstream code, re-applies the channel block, pushes
the result to the fork, builds on GitHub (about 35 minutes), and publishes a
release with two APKs and, when its build succeeds, a Mac app. It can end in
four ways.

**`Released: <link>`** A new release is published. Share the link, or the
permanent one: `https://github.com/<account>/maxplus/releases/latest`.

**`Nothing new: <link>`** Upstream has not changed since the last release.

**`The channel block could not be re-applied automatically. Nothing was
published.`** Upstream changed a line the block hooks into. The command lists
the files. Fix them, then run:

```
git add <files> && git rebase --continue && kids/update
```

To give up and go back to how things were: `git rebase --abort`.

**`<job> did not pass.` or `The release did not finish successfully`**
The channel tests, the Android build, or the release checks failed on GitHub.
The command prints a link to the run. Nothing was published and the previous
release stays the latest. If the Android build also fails on upstream's own
latest run, the break is upstream's: wait for their fix and run the command
again.

Keep one clone for updates. The command overwrites the fork's `kids` branch
with the local one.

## One-time setup

1. Fork `junioraww/maxplus` on GitHub. In the clone, name the upstream remote
   `upstream` and the fork `origin`.
2. Push the `kids` branch to the fork, make it the fork's default branch, and
   enable Actions on the fork. Do not push `main`: upstream's pipeline starts
   on every push to `main`.
3. Create a signing key (see below).
4. Store four secrets and one variable on the fork:

   ```
   base64 -i ~/maxplus-kids-signing/release.jks | gh secret set ANDROID_KEYSTORE_BASE64
   gh secret set ANDROID_KEY_ALIAS --body maxplus-kids
   gh secret set ANDROID_KEYSTORE_PASSWORD
   gh secret set ANDROID_KEY_PASSWORD
   gh variable set KIDS_SIGNING_SHA256 --body "<fingerprint>"
   ```

   The fingerprint is the key's SHA-256, lowercase, with the colons removed.
   The release refuses to publish an APK signed with any other key.

## The signing key

```
mkdir -p ~/maxplus-kids-signing && cd ~/maxplus-kids-signing
keytool -genkeypair -v -keystore release.jks -alias maxplus-kids -keyalg RSA -keysize 4096 -validity 10000
keytool -list -v -keystore release.jks -alias maxplus-kids | grep 'SHA256:'
```

The keystore is never committed (`*.jks` is ignored). Back up `release.jks`
and its passwords somewhere off this computer. If they are lost, new APKs
cannot update an installed app: every user has to uninstall it, losing its
data on that phone, and install again.

## Which APK

Each release has two files. They are different apps to Android, so pick one
per phone; switching later means uninstalling the first.

- **`…-push-official-id.apk`** replaces the official MAX app, which must be
  uninstalled first and cannot be installed while this one is present.
  Notifications come through Google push.
- **`…-standalone.apk`** installs next to the official MAX app. It keeps its
  own background connection, so exempt it from battery saving.

## The Mac app

The same build also produces a Mac app. When that build succeeds, the release
carries it as `…-macos.dmg`; when it fails, the release goes out without it
and says so. It is not signed with an Apple certificate, so macOS asks for
"Open Anyway" in System Settings, Privacy & Security, on first launch.

## Tests

```
bun x playwright test tests/kids_channel_block.spec.js tests/kids_no_channels.spec.js
kids/test-update.sh
```

The release runs the first command itself and publishes nothing if it fails.
