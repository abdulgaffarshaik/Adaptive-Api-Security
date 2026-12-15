const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,128}$/;

export const PASSWORD_POLICY_MESSAGE =
  "Password must be 12-128 characters and include at least one uppercase letter, one lowercase letter, one number, and one special character.";

export const isStrongPassword = (password) => {
  return typeof password === "string" && STRONG_PASSWORD_REGEX.test(password);
};
