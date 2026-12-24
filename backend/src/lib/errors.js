// An error whose message is safe to show to the person using the app.
function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.expose = true;
  return err;
}

module.exports = { httpError };
