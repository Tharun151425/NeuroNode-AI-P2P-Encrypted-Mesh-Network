/**
 * Simple in-memory rate limiter middleware.
 * No external dependencies — tracks request counts per IP in a Map.
 */

const requestCounts = new Map(); // Map<ip, { count, resetTime }>

/**
 * Create a rate limiter middleware.
 * @param {Object} options
 * @param {number} options.windowMs - Time window in milliseconds (default: 60000 = 1 minute)
 * @param {number} options.maxRequests - Max requests per window (default: 100)
 * @param {string} options.message - Error message when rate limited
 */
function createRateLimiter({ windowMs = 60000, maxRequests = 100, message = 'Too many requests, please try again later.' } = {}) {
    // Cleanup stale entries every minute
    setInterval(() => {
        const now = Date.now();
        for (const [ip, data] of requestCounts) {
            if (now > data.resetTime) {
                requestCounts.delete(ip);
            }
        }
    }, 60000);

    return (req, res, next) => {
        const ip = req.ip || req.connection.remoteAddress || 'unknown';
        const now = Date.now();

        let data = requestCounts.get(ip);
        if (!data || now > data.resetTime) {
            data = { count: 0, resetTime: now + windowMs };
            requestCounts.set(ip, data);
        }

        data.count++;

        // Set rate limit headers
        res.set('X-RateLimit-Limit', String(maxRequests));
        res.set('X-RateLimit-Remaining', String(Math.max(0, maxRequests - data.count)));
        res.set('X-RateLimit-Reset', String(Math.ceil(data.resetTime / 1000)));

        if (data.count > maxRequests) {
            return res.status(429).json({ error: message });
        }

        next();
    };
}

module.exports = { createRateLimiter };
