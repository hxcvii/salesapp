'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const sql = fs.readFileSync(
  'sql/candidates/invite-peek-token-bound-v1.sql',
  'utf8'
);

const TOKEN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$/;
function normalizeToken(value) {
  return String(value ?? '').trim().toUpperCase();
}
function acceptsToken(value) {
  return TOKEN.test(normalizeToken(value));
}

test('accepts generated 12-character token alphabet', () => {
  assert.equal(acceptsToken('ABCDEFGHJKLM'), true);
  assert.equal(acceptsToken('23456789ABCD'), true);
  assert.equal(acceptsToken('abcdefghjklm'), true);
});

test('rejects null, empty, short, oversized and non-alphabet input', () => {
  for (const value of [null, '', 'ABC', 'ABCDEFGHIJKLM', 'ABCD-EFGHIJK', 'ABCDEFGHIJK0', 'ABCDEFGHIJK1', 'ABCDEFGHIJKI', 'ABCDEFGHIJKO']) {
    assert.equal(acceptsToken(value), false, String(value));
  }
});

test('candidate applies validation before invite-table lookup', () => {
  const guard = sql.indexOf("if v_token !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$'");
  const lookup = sql.indexOf('from public.org_invites');
  assert.notEqual(guard, -1);
  assert.notEqual(lookup, -1);
  assert.ok(guard < lookup, 'input validation must run before indexed lookup');
});

test('candidate preserves SECURITY DEFINER and pinned search_path', () => {
  assert.match(sql, /STABLE\s+SECURITY DEFINER/i);
  assert.match(sql, /SET search_path TO 'pg_catalog', 'public'/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.invite_peek\(p_token text\)/i);
});

test('candidate does not change grants or write application data', () => {
  assert.doesNotMatch(sql, /\b(GRANT|REVOKE|ALTER ROLE)\b/i);
  assert.doesNotMatch(sql, /\b(INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE)\b/i);
});
