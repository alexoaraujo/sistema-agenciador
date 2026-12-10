import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const review = 'fix/peos-p2-preview-build-20261210';
const sha = '0123456789abcdef'.repeat(2) + '01234567';
const principal = 'prj_3vdcS8oG8Hp0UGdbFt6fgWbbeiEP';
const valid = {
  VERCEL_ENV: 'preview',
  VERCEL_TARGET_ENV: 'preview',
  VERCEL_PROJECT_ID: 'prj_I7D83LpNZQRk3i2ljbeiCFNqTCkx',
  VERCEL_GIT_PROVIDER: 'github',
  VERCEL_GIT_REPO_ID: '1475209225',
  VERCEL_GIT_REPO_OWNER: 'alexoaraujo',
  VERCEL_GIT_REPO_SLUG: 'sistema-agenciador',
  VERCEL_GIT_COMMIT_REF: 'preview',
  VERCEL_GIT_COMMIT_SHA: sha,
  PEOS_PREVIEW_BUILD_APPROVED_SHA: sha,
};

// Exercise the actual command, including its exit-code translation.
// Never inherit credentials or Git metadata from a developer or CI environment.
function expectExit(expected, env, cwd = root) {
  const result = spawnSync('/bin/sh', ['-c', config.ignoreCommand], {
    cwd, env: { PATH: '/usr/bin:/bin', ...env }, encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, expected, result.stderr);
  assert.equal(result.stdout, '');
}

test('Git excludes the review branch only', () => {
  assert.deepEqual(config.git.deploymentEnabled, { [review]: false });
});

test('P2 allows exact Preview identity with a matching reviewed SHA', () => {
  expectExit(1, valid);
  const next = 'f'.repeat(40);
  expectExit(1, { ...valid, VERCEL_GIT_COMMIT_SHA: next, PEOS_PREVIEW_BUILD_APPROVED_SHA: next });
});

for (const key of Object.keys(valid)) {
  test('P2 skips missing, empty and incorrect ' + key, () => {
    const other = { ...valid };
    delete other[key];
    expectExit(0, other);
    for (const value of ['', valid[key] + ' ', valid[key] + '\n', '*', 'wrong']) {
      expectExit(0, { ...valid, [key]: value });
    }
  });
}

test('P2 skips malformed matching hashes, stale approvals and legacy branches', () => {
  for (const value of [sha.slice(1), sha + '0', sha.toUpperCase(), 'g'.repeat(40),
    sha.slice(1) + '\n', '*'.repeat(40), '$(exit 1)', 'é'.repeat(40)]) {
    expectExit(0, { ...valid, PEOS_PREVIEW_BUILD_APPROVED_SHA: value, VERCEL_GIT_COMMIT_SHA: value });
  }
  expectExit(0, { ...valid, VERCEL_GIT_COMMIT_SHA: 'f'.repeat(40) });
  expectExit(0, { ...valid, PEOS_PREVIEW_BUILD_APPROVED_SHA: '', AGENCY_OPERATIONAL_APPROVED_SHA: sha });
  for (const ref of ['main', 'development', review, 'refs/heads/preview', 'peos-postmerge-preview-main-20261208']) {
    expectExit(0, { ...valid, VERCEL_GIT_COMMIT_REF: ref, AGENCY_OPERATIONAL_APPROVED_SHA: sha });
  }
  expectExit(0, { ...valid, VERCEL_TARGET_ENV: 'staging' });
});

test('principal keeps Preview, unknown projects and non-Preview builds skip', () => {
  expectExit(1, { VERCEL_PROJECT_ID: principal, VERCEL_ENV: 'preview' });
  expectExit(0, {});
  for (const id of [principal, valid.VERCEL_PROJECT_ID]) {
    for (const target of ['production', 'development', '']) {
      expectExit(0, { ...valid, VERCEL_PROJECT_ID: id, VERCEL_ENV: target, VERCEL_TARGET_ENV: target });
    }
  }
});

test('missing, broken or ambiguous helper cannot accidentally authorize a build', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'peos-preview-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'scripts', 'vercel');
  mkdirSync(dir, { recursive: true });
  expectExit(0, valid, cwd);
  for (const script of ['exit 0', 'exit 1', 'if', 'echo build; exit 1', 'echo build; echo extra']) {
    writeFileSync(join(dir, 'preview-build.sh'), script);
    expectExit(0, valid, cwd);
  }
});
