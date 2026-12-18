import { bufToHex, strToBuf } from './keystore';

export function generateClientSeed(): string {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  return bufToHex(arr);
}

export async function sha256Hex(text: string): Promise<string> {
  return bufToHex(await crypto.subtle.digest('SHA-256', strToBuf(text)));
}

export async function combinedFingerprint(
  serverSeed: string,
  clientSeedInitiator: string,
  clientSeedCounter: string,
  termsHash: string,
): Promise<string> {
  return sha256Hex(`${serverSeed}|${clientSeedInitiator}|${clientSeedCounter}|${termsHash}`);
}

export async function verifyCombinedFingerprint(
  serverSeed: string,
  clientSeedInitiator: string,
  clientSeedCounter: string,
  termsHash: string,
  expected: string,
): Promise<boolean> {
  if (!serverSeed || !clientSeedInitiator || !clientSeedCounter || !termsHash || !expected) {
    return false;
  }
  const computed = await combinedFingerprint(
    serverSeed, clientSeedInitiator, clientSeedCounter, termsHash,
  );
  return computed === expected.toLowerCase();
}
