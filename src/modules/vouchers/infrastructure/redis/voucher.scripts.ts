/**
 * The Lua scripts behind the voucher counters in Redis. Redis runs one script from start to end
 * before it starts the next, so each of these is one indivisible step: nobody can slip in between
 * its "check" and its "change". That is the whole point of using Lua here.
 *
 * Every key a script touches is passed in `KEYS` (never built inside the script), the habit that
 * keeps scripts working on a Redis Cluster.
 */

/**
 * Takes one use of a voucher for an order, or nothing.
 *
 * KEYS[1]  "this order took a use" record    KEYS[2]  index of those records
 * KEYS[3]  uses taken, all users             KEYS[4]  uses taken by this user
 * ARGV[1]  order id    ARGV[2]  the record ("voucherId|userId")    ARGV[3]  record TTL in seconds
 * ARGV[4]  the voucher's total limit         ARGV[5]  the voucher's limit per user
 *
 * Returns { code, ... }:
 *   0                 taken
 *   1, p1, p2         these counters (1 = all users, 2 = this user) are missing: rebuild them first
 *   2                 every use is taken
 *   3                 this user has used up their share
 *   4                 this order already took a use of this voucher for this user
 *   5                 this order already took a use of something else
 */
export const TAKE_SCRIPT = `
local existing = redis.call('GET', KEYS[1])
if existing then
  if existing == ARGV[2] then
    return {4}
  end
  return {5}
end

local missing = {}
if redis.call('EXISTS', KEYS[3]) == 0 then
  missing[#missing + 1] = 1
end
if redis.call('EXISTS', KEYS[4]) == 0 then
  missing[#missing + 1] = 2
end
if #missing > 0 then
  return {1, unpack(missing)}
end

if tonumber(redis.call('GET', KEYS[3])) >= tonumber(ARGV[4]) then
  return {2}
end
if tonumber(redis.call('GET', KEYS[4])) >= tonumber(ARGV[5]) then
  return {3}
end

redis.call('INCR', KEYS[3])
redis.call('INCR', KEYS[4])
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
local now = redis.call('TIME')
redis.call('ZADD', KEYS[2], now[1] * 1000 + math.floor(now[2] / 1000), ARGV[1])
return {0}
`;

/**
 * Gives back what TAKE took, but only if the order's "took a use" record still exists, and removes
 * the record in the same step. A request that undoes its own take and a repair job that finds the
 * same take leaked can both run it: whichever gets there first gives the use back, the other finds
 * no record and gives back nothing.
 *
 * KEYS[1]  record    KEYS[2]  index    KEYS[3]  uses taken, all users    KEYS[4]  uses taken by the user
 * ARGV[1]  order id
 * Returns 1 when it gave the use back, 0 when there was no record.
 */
export const UNDO_TAKE_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  redis.call('ZREM', KEYS[2], ARGV[1])
  return 0
end
for i = 3, 4 do
  if redis.call('EXISTS', KEYS[i]) == 1 and tonumber(redis.call('GET', KEYS[i])) > 0 then
    redis.call('DECR', KEYS[i])
  end
end
redis.call('DEL', KEYS[1])
redis.call('ZREM', KEYS[2], ARGV[1])
return 1
`;

/**
 * Gives back the use of an order that was closed, once. The "given back" marker is written first
 * (only if it is not there yet) and the counters go down only when this call wrote it, so running
 * it again, or twice at the same time, takes nothing more off. A counter that does not exist is
 * skipped, NOT created: a number made from "one less" alone would be wrong, the real number is
 * what the orders say, and the next read rebuilds it.
 *
 * KEYS[1]  "given back" marker    KEYS[2]  uses taken, all users    KEYS[3]  uses taken by the user
 * ARGV[1]  marker TTL in seconds
 * Returns 1 when this call gave the use back, 0 when it had been given back already.
 */
export const GIVE_BACK_SCRIPT = `
local written = redis.call('SET', KEYS[1], '1', 'NX', 'EX', ARGV[1])
if not written then
  return 0
end
for i = 2, 3 do
  if redis.call('EXISTS', KEYS[i]) == 1 and tonumber(redis.call('GET', KEYS[i])) > 0 then
    redis.call('DECR', KEYS[i])
  end
end
return 1
`;
