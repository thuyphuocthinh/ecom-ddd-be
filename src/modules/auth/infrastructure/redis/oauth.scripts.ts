/** Atomic single-use read-and-delete so concurrent callbacks or exchange calls cannot redeem twice. */
export const CONSUME_ONCE_SCRIPT = `
  local val = redis.call("GET", KEYS[1])
  if not val then
    return false
  end
  redis.call("DEL", KEYS[1])
  return val
`;
