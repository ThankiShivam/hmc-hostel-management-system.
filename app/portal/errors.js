class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function text(value, name, max = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new HttpError(400, `${name} must contain 1–${max} characters.`);
  return value.trim();
}
function id(value) {
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value)))
    throw new HttpError(400, 'Invalid numeric identifier.');
  return Number(value);
}
module.exports = { HttpError, text, id };
