import { jwtVerify, SignJWT } from "jose";
import { deriveKey } from "./crypto.js";
import { unauthorized } from "./errors.js";

/** Who signs in with a link that they receive by email. */
export type SessionActor = "customer" | "affiliate";

export interface Session {
  id: string;
  signedInAt: Date;
}

/** The sessions of the customers and of the affiliates: a signed token, which the store keeps in a cookie. */
export class Sessions {
  readonly #key: Buffer;

  /** @param secret Signs the tokens. */
  constructor(secret: string) {
    this.#key = deriveKey(secret, "store-session");
  }

  /**
   * Open a session.
   *
   * @param actor Whose.
   * @param id Their id.
   * @param days How long it lasts.
   * @returns The token.
   */
  issue(actor: SessionActor, id: string, days: number): Promise<string> {
    return new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setAudience(actor)
      .setIssuedAt()
      .setExpirationTime(`${days}d`)
      .sign(this.#key);
  }

  /**
   * Read the session of a request. Whoever it names may have left since: the caller checks it.
   *
   * @param request The request.
   * @param actor Who should be signed in.
   * @returns Who it is; null without a token.
   * @throws {StoreError} If the token is not valid any more.
   */
  async read(request: Request, actor: SessionActor): Promise<Session | null> {
    const token = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.#key, {
        audience: actor,
        algorithms: ["HS256"],
        requiredClaims: ["sub", "iat", "exp"],
      });
      return { id: payload.sub!, signedInAt: new Date(payload.iat! * 1000) };
    } catch {
      throw unauthorized("Sign in again");
    }
  }
}
