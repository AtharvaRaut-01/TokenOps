import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User } from "../models/user.js";
import { HttpError, isDuplicate } from "../middleware/errors.js";

const password = z.string().refine((p) => {
  const bytes = Buffer.byteLength(p, "utf8");
  return bytes >= 10 && bytes <= 72;
}, "Password must be 10–72 UTF-8 bytes.");
export const credentialsSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    password,
  })
  .strict();

const issuer = "tokenops";
const audience = "tokenops-api";
const tokenSeconds = 3600;
const saltRounds = 12;
// Use a fixed valid hash on unknown emails to reduce the timing difference
// between an incorrect password and an account that does not exist.
const dummyHash = bcrypt.hashSync("tokenops-invalid-password", saltRounds);

export function issueSession(
  user: { _id: { toString(): string }; email: string },
  secret: string,
) {
  const accessToken = jwt.sign({}, secret, {
    algorithm: "HS256",
    subject: user._id.toString(),
    issuer,
    audience,
    expiresIn: tokenSeconds,
  });
  const decoded = jwt.decode(accessToken) as { exp: number };
  return {
    user: { id: user._id.toString(), email: user.email },
    accessToken,
    expiresAt: new Date(decoded.exp * 1000).toISOString(),
    expiresIn: tokenSeconds,
  };
}

export function verifySubject(token: string, secret: string) {
  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ["HS256"],
      issuer,
      audience,
    });
    if (
      typeof payload === "string" ||
      !payload.sub ||
      !/^[a-f0-9]{24}$/i.test(payload.sub) ||
      typeof payload.exp !== "number"
    )
      throw new Error();
    return payload.sub;
  } catch {
    throw new HttpError(
      401,
      "UNAUTHORIZED",
      "Session is invalid or expired. Sign in again.",
    );
  }
}

export async function register(body: unknown, secret: string) {
  const { email, password } = credentialsSchema.parse(body);
  const passwordHash = await bcrypt.hash(password, saltRounds);
  try {
    const user = await User.create({ email, passwordHash });
    return issueSession(user, secret);
  } catch (error) {
    if (isDuplicate(error))
      throw new HttpError(
        409,
        "EMAIL_EXISTS",
        "An account with this email already exists.",
      );
    throw error;
  }
}

export async function login(body: unknown, secret: string) {
  const { email, password } = credentialsSchema.parse(body);
  const user = await User.findOne({ email }).select("+passwordHash");
  const matches = await bcrypt.compare(
    password,
    user?.passwordHash ?? dummyHash,
  );
  if (!user || !matches)
    throw new HttpError(
      401,
      "INVALID_CREDENTIALS",
      "Invalid email or password.",
    );
  return issueSession(user, secret);
}
