/** What Facebook (Meta Graph API) vouches for about a person. */
export interface FacebookIdentity {
  /** Facebook's stable app-scoped user id. Never changes. */
  id: string;
  /** Full name from Facebook profile. */
  name?: string;
  /** Verified email from Facebook (lower-cased and trimmed). May be undefined if user registered Facebook via phone. */
  email?: string;
  /** Picture URL from Facebook. */
  picture?: string;
}
