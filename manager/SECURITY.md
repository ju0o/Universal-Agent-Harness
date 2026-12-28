# Security

## Data handling
- Harness Manager reads local configuration files to show status.
- Sensitive values (tokens/keys/password-like values) should not be displayed; masking is applied where detected.
- User data stays local unless the user explicitly uses an external feature.

## Reporting
- Do not include real secrets in public issues.
- Report vulnerabilities privately to the repository owner before public disclosure.

## Release safety
- Verify SHA256 before running downloaded binaries.
- Windows portable binaries may be unsigned; SmartScreen warnings can appear.
