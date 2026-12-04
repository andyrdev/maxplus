This is an unofficial, modified build of Max+ with channels hidden. Groups and private chats work as usual. The source is on the [`kids` branch of this repository]({{SOURCE}}), under the GPL-3.0 licence.

For Android there are two files. Pick one.

## Push (`...-push-official-id.apk`)

- It replaces the official MAX app. Uninstall the official app first. Android will not let both be installed at the same time.
- Notifications arrive through Google push. This uses a service run by the company behind MAX. It may stop working.
- It needs Google Play services on the phone.

## Standalone (`...-standalone.apk`)

- It installs next to the official MAX app. If channels must stay out of reach, remove the official app yourself.
- It keeps its own connection open in the background. This uses more battery.
- Exempt it from battery saving in the phone settings. If you do not, notifications may be late.

## Switching between the two

Android sees these as two different apps. To switch from one to the other, you must uninstall the first one. You will lose its data on that phone.

Built from upstream commit: {{UPSTREAM}}
