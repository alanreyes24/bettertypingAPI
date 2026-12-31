const mongoose = require("mongoose");

// While connected, the MongoDB driver pings the cluster every 10 seconds. That
// outbound traffic stops Railway from putting this service to sleep, so connect
// on demand and disconnect once no request has needed the database for a while.
const IDLE_MS = Number(process.env.DB_IDLE_MS) || 60 * 1000;

let activeRequests = 0;
let idleTimer = null;
let connecting = null;
let disconnecting = null;

async function connect() {
  if (disconnecting) await disconnecting;
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    connecting = mongoose
      .connect(process.env.CONNECT_URI, {
        useNewUrlParser: true,
        useUnifiedTopology: true,
      })
      .finally(() => {
        connecting = null;
      });
  }
  await connecting;
}

function disconnectWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (activeRequests > 0) return;
    disconnecting = mongoose
      .disconnect()
      .catch((err) => console.error("Error closing idle database connection:", err))
      .finally(() => {
        disconnecting = null;
      });
  }, IDLE_MS);
}

// Express middleware: holds the connection open for the life of the request.
async function withDatabase(req, res, next) {
  activeRequests += 1;
  clearTimeout(idleTimer);
  res.once("close", () => {
    activeRequests -= 1;
    if (activeRequests === 0) disconnectWhenIdle();
  });

  try {
    await connect();
  } catch (err) {
    console.error("Database connection failed:", err);
    if (!res.headersSent) res.status(503).send("Database unavailable");
    return;
  }
  next();
}

module.exports = { withDatabase };
