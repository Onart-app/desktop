# Security

Onart is an alpha. The newest release is the only one that gets fixes.

## Reporting a vulnerability

Please report it privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**
([private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).
Do not open a public issue or a pull request for it.

Say what you found, the release you found it in, and how to repeat it. You will get an answer here; once a fix is released, the
advisory is published.

## What Onart touches

Onart runs on your computer, keeps your pictures, settings and models there, and listens on loopback unless you open the studio
to other devices on your network. It downloads models and the ComfyUI engine only when you ask. The installer is not signed;
each release carries `SHA256SUMS` and a `.sha256` file for the installer so you can check what you downloaded.
