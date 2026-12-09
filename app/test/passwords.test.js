const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, tokenHash } = require('../portal/passwords');
test('scrypt uses random salts, checks passwords and rejects malformed hashes', async () => {
  const password='A-long-demo-password!';
  const first=await hashPassword(password),second=await hashPassword(password);
  assert.notEqual(first,second);
  assert.equal(await verifyPassword(password,first),true);
  assert.equal(await verifyPassword('wrong password',first),false);
  assert.equal(await verifyPassword(password,'scrypt$bad$bad'),false);
  await assert.rejects(hashPassword('short'));
  assert.equal(tokenHash('token').length,64);
  assert.notEqual(tokenHash('token'),'token');
});
