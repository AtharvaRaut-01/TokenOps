import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { issueSession, verifySubject } from "./services/auth.js";
import { HttpError } from "./middleware/errors.js";

const secret = "unit-test-secret-with-at-least-32-bytes";
const user = { _id: "0123456789abcdef01234567", email: "auth@example.test" };
const claims: jwt.SignOptions = {
  algorithm: "HS256",
  issuer: "tokenops",
  audience: "tokenops-api",
  subject: user._id,
};

test("issued session exposes a 3600-second lifetime matching its verified JWT", () => {
  const session = issueSession(user, secret);
  const payload = jwt.verify(session.accessToken, secret) as jwt.JwtPayload;
  assert.equal(session.expiresIn, 3600);
  assert.equal(payload.exp! - payload.iat!, session.expiresIn);
  assert.equal(session.expiresAt, new Date(payload.exp! * 1000).toISOString());
  assert.equal(verifySubject(session.accessToken, secret), user._id);
});

const invalidClaims: [string, jwt.SignOptions][] = [
  ["wrong issuer", { ...claims, issuer: "other", expiresIn: 3600 }],
  ["wrong audience", { ...claims, audience: "other", expiresIn: 3600 }],
  ["unsupported algorithm", { ...claims, algorithm: "HS384", expiresIn: 3600 }],
  ["missing expiration", claims],
];
for (const [label, options] of invalidClaims) {
  test("JWT verification rejects " + label, () => {
    const token = jwt.sign({}, secret, options);
    assert.throws(
      () => verifySubject(token, secret),
      (error) =>
        error instanceof HttpError &&
        error.status === 401 &&
        error.code === "UNAUTHORIZED",
    );
  });
}
