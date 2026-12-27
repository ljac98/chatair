import * as argon2 from 'argon2';

describe('credential security', () => {
  it('hashes passwords and verifies only the original value', async () => {
    const hash = await argon2.hash('sample-password-123');
    expect(hash).not.toBe('sample-password-123');
    await expect(argon2.verify(hash, 'sample-password-123')).resolves.toBe(true);
    await expect(argon2.verify(hash, 'wrong-password')).resolves.toBe(false);
  });
});
