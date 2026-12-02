# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] - Unreleased

First public release.

### Added

- `@verify-element/core`: the `<verify-element>` custom element for
  phone (SMS, WhatsApp) and email verification, with no runtime dependencies.
- `@verify-element/server`: Fetch/WinterCG handler for Twilio Verify,
  with a mock provider and rate limiting by IP, destination and interval.
- React, Vue and Svelte wrappers.
- Go core (`twilioverify`) with Verify, TOTP and a server-to-server HTTP API.
- Static demo pages with Twilio mocked in the browser.
