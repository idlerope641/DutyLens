/**
 * WebAuthn as a gate, not as a key store.
 *
 * A passkey proves the user is present; it is not used as a KDF, because a
 * browser assertion is not a stable secret. The passphrase still wraps the data
 * key, and a successful assertion unlocks a device copy of that key (which is
 * itself PBKDF2-wrapped with an empty passphrase, exactly like the session key).
 * So WebAuthn is only offered once a passphrase exists, and the passphrase keeps
 * working if the authenticator is lost.
 */
export async function webauthnAvailable(): Promise<boolean> {
  try {
    if (!window.PublicKeyCredential || !navigator.credentials) return false
    if (!window.isSecureContext) return false
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

function random(n = 32) {
  return crypto.getRandomValues(new Uint8Array(n))
}

export async function registerBiometric(userName: string): Promise<string | null> {
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: random(),
        rp: { name: 'DutyLens', id: location.hostname },
        user: { id: random(16), name: userName || 'officer', displayName: 'DutyLens' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null
    if (!cred) return null
    const b64 = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)))
    localStorage.setItem('dl.cred', b64)
    return b64
  } catch {
    return null
  }
}

export async function assertBiometric(): Promise<boolean> {
  try {
    const stored = localStorage.getItem('dl.cred')
    if (!stored) return false
    const rawId = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0))
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: random(),
        timeout: 60_000,
        userVerification: 'required',
        allowCredentials: [{ type: 'public-key', id: rawId, transports: ['internal'] }],
      },
    })
    return !!res
  } catch {
    return false
  }
}

export function biometricEnrolled(): boolean {
  return !!localStorage.getItem('dl.cred')
}
