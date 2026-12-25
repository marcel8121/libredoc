import { decryptSecret, encryptSecret } from '../common/secret-crypto';
import { reencrypt } from './secret-rotation.service';

describe('reencrypt', () => {
  const [oldSecret, newSecret, purpose] = ['a'.repeat(32), 'b'.repeat(32), 'ldap-bind'];

  it('converts values of the previous secret', () => {
    const value = reencrypt(encryptSecret('pw', oldSecret, purpose), oldSecret, newSecret, purpose);
    expect(decryptSecret(value, newSecret, purpose)).toBe('pw');
  });

  it('leaves converted values alone, so a second start changes nothing', () => {
    expect(reencrypt(encryptSecret('pw', newSecret, purpose), oldSecret, newSecret, purpose)).toBeNull();
  });

  it('rejects values of an unknown secret', () => {
    const value = encryptSecret('pw', 'c'.repeat(32), purpose);
    expect(() => reencrypt(value, oldSecret, newSecret, purpose)).toThrow();
  });
});
