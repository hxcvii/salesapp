# Customer Reference Scope Guard — Two-Session Concurrency Test

Status: manual disposable-database procedure; not yet executed.

## Preconditions
- Fresh disposable PostgreSQL database, preferably PostgreSQL 16.
- Candidate forward SQL installed successfully in that disposable database.
- Two independent `psql` sessions connected to the same database.
- Use isolated customer UUIDs not referenced by any sale.

## Case A — sale link acquires the customer lock first

**Session A**
```sql
begin;
insert into public.sales
  (id,workspace_type,seller_user_id,seller_workspace_id,customer_id)
values
  ('30000000-0000-4000-8000-000000000001',
   'personal',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   '10000000-0000-4000-8000-000000000001');
-- Keep transaction open.
```

**Session B**
```sql
begin;
update public.customers
set seller_workspace_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
where id='10000000-0000-4000-8000-000000000001';
-- Expected to block until Session A commits.
```

**Session A**
```sql
commit;
```

**Session B**
- Expected: UPDATE resumes and fails with SQLSTATE `23514`.
- Then run `rollback;`.

## Case B — customer scope update acquires the row lock first

Use a second personal customer with no existing sales. Substitute its UUID below.

**Session A**
```sql
begin;
update public.customers
set seller_workspace_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'
where id='10000000-0000-4000-8000-000000000002';
-- Keep transaction open.
```

**Session B**
```sql
begin;
insert into public.sales
  (id,workspace_type,seller_user_id,seller_workspace_id,customer_id)
values
  ('30000000-0000-4000-8000-000000000002',
   'personal',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
   '10000000-0000-4000-8000-000000000002');
-- Expected to block until Session A commits.
```

**Session A**
```sql
commit;
```

**Session B**
- Expected: INSERT resumes and fails with SQLSTATE `23514`.
- Then run `rollback;`.

## Evidence to capture
- `select version();`
- Both session transcripts, including which statement blocked.
- The SQLSTATE and message from the rejected statement.
- `pg_locks` snapshot if either session waits unexpectedly.
- Repeat with UPDATE of an existing sale's `customer_id`, not only INSERT.

Do not run this procedure on Production or Staging. It is not a substitute for the full-schema integration suite, deadlock stress, or application regression tests.