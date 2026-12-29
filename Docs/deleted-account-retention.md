# Deleted account retention

Permanent viewer removal is different from suspension. Both the viewer and tenant-admin deletion routes lock the account, cancel local renewals, clear profile and viewing data, and keep an inactive, anonymized account reference for financial relationships. The profile cannot be restored. Verify external billing cancellation separately.

A payment (including unsuccessful attempts), invoice, subscription (including trials), or paid rental triggers a separate encrypted snapshot of the name, email and populated billing address at deletion. Only explicitly approved tenants retain the verified phone. This is not proof of the payer's identity at purchase. There is no backfill for identities already erased. Approve the categories, legal basis, retention start date and period by jurisdiction before rollout.

## Deployment

1. Back up PostgreSQL. Run Alembic through `d8e0f2a4b6c8` before starting updated application processes. Verify `end_users.deleted_at` and the `legal_audit_append_only` trigger. Metadata creation alone is insufficient. Use a non-owner runtime role without trigger, DDL or audit mutation privileges. The migration intentionally prevents destructive downgrade.
2. Inject these JSON environment values into the backend using the deployment secret manager. Replace placeholders with canonical UUIDs and an approved integer number of days. The number below illustrates format only.

```text
LEGAL_ARCHIVE_KEYS=["<dedicated Fernet key>"]
LEGAL_RETENTION_DAYS={"<tenant UUID>":365}
LEGAL_ARCHIVE_OPERATORS={"<tenant UUID>":["<SuperAdmin UUID>"]}
LEGAL_ARCHIVE_PHONE_TENANTS=[]
```

3. Generate a dedicated key with `Fernet.generate_key()` in a secure provisioning environment. Never reuse an application signing key. To rotate, prepend the new key and retain previous keys until every dependent record, hold and required backup is retired or re-encrypted. Missing policy or unavailable encryption blocks financial removal. Operator access defaults to none.
4. Restart the API and scheduler with matching configuration, verify the job runs, then release the admin UI and mobile app. Test with synthetic accounts first. Do not capture compliance request or response bodies in logs or monitoring.

## Case handling

Tenant admins use Users > Deleted Accounts with an exact financial reference, dispute reason and external support ticket ID. The ID is recorded, not verified against an external helpdesk. Original viewer tickets are erased on removal. Verify the claimant through the support process before discussing any transaction. Access requires owner privileges or all of `audience.manage`, `audience.tickets.manage`, `monetization.view`, `audience.subscriptions.view` and `audience.rent_ppv.view`. The lookup is read-only, masks contact details and logs matches and misses. Escalate full identity requests to an authorized SuperAdmin through the case system. No tenant export or recovery is available.

In SuperAdmin > Compliance > Deleted Accounts select the tenant, purpose and internal case ID. Never use personal data as a case ID. Search by exact gateway transaction, invoice number, subscription, payment, rental or archive ID. Record the archive ID in the case system for audit lookup after purge. Only authorized SuperAdmins can reveal, export or manage holds. Exports are plaintext JSON: store only in approved case storage and enforce its own deletion schedule.

Successful lookups, access, exports, hold changes and purges are recorded separately. The UI shows the latest 100 events. Protect audit records and backups independently; a database owner can disable triggers. Review access grants and holds regularly. Remove access by updating the allowlist and restarting all instances.

Expiry is fixed at deletion; later policy changes are not retroactive. Expired identities are inaccessible unless already on hold. The scheduler deletes up to 500 expired unheld snapshots hourly; monitor backlog and job failures. Releasing an expired hold erases the snapshot immediately. Financial ledgers, audit records, mail logs, media storage, external processors, backups and downloaded exports require separate lifecycle policies. Apply outstanding deletions and holds before returning restored backups to service.