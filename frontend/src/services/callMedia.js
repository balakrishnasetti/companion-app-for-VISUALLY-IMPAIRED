export function getCallVideoConstraints(isCaller) {
  return { facingMode: { ideal: isCaller ? 'environment' : 'user' } };
}
