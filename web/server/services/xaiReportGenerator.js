/**
 * xAI Threat Report Generator
 *
 * Generates human-readable Threat Intelligence Reports when the ML engine
 * flags a user as anomalous. Uses Google Gemini API (free tier) for LLM-based
 * explanations, with a template-based fallback when the API key is not set.
 *
 * Privacy: Only behavioral statistics are sent to the LLM, never raw message content.
 */

const http = require('http');
const https = require('https');

// ─── CONFIGURATION ──────────────────────────────────────────────────────────

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = 'gemini-2.0-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
const REPORT_CACHE_TTL_MS = 60000; // Don't regenerate within 60s for same IP
const MAX_TOKENS = 300;

// Report cache: Map<ip, { report, timestamp }>
const reportCache = new Map();

// ─── LLM PROMPT TEMPLATE ────────────────────────────────────────────────────

function buildPrompt(ip, score, attackType, features, anomalousFeatures) {
    const featureLines = Object.entries(features || {})
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n');

    const anomalousLines = Object.entries(anomalousFeatures || {})
        .map(([k, v]) => `- ${k}: ${v}x above normal`)
        .join('\n');

    return `You are a network security analyst for a local mesh network called NeuroNode. A user has been flagged by the AI anomaly detection system. Analyze their behavioral telemetry and write a concise threat assessment.

User IP: ${ip}
Anomaly Score: ${(score * 100).toFixed(1)}%
Classified Attack Type: ${attackType || 'unknown'}

Behavioral Telemetry (last 30 seconds):
${featureLines}

Most Anomalous Features (deviation from normal baseline):
${anomalousLines}

Write a 2-3 sentence threat assessment. Be specific about which behavioral metrics are abnormal and what real-world attack pattern this indicates. Use technical but clear language suitable for a security dashboard.`;
}

// ─── GEMINI API CALL ────────────────────────────────────────────────────────

async function callGemini(prompt) {
    if (!GEMINI_API_KEY) {
        return null; // No API key, use fallback
    }

    const payload = JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
            maxOutputTokens: MAX_TOKENS,
            temperature: 0.3 // Low temp for consistent factual output
        }
    });

    return new Promise((resolve, reject) => {
        const urlObj = new URL(GEMINI_URL);
        const options = {
            hostname: urlObj.hostname,
            port: 443,
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            },
            timeout: 10000
        };

        const req = https.request(options, (res) => {
            let body = '';
            res.on('data', chunk => body += chunk);
            res.on('end', () => {
                try {
                    const data = JSON.parse(body);
                    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
                    if (text) {
                        resolve(text.trim());
                    } else {
                        console.error('[xAI] Gemini response missing text:', body.slice(0, 200));
                        resolve(null);
                    }
                } catch (e) {
                    console.error('[xAI] Failed to parse Gemini response:', e.message);
                    resolve(null);
                }
            });
        });

        req.on('error', (e) => {
            console.error('[xAI] Gemini API error:', e.message);
            resolve(null); // Don't reject, use fallback
        });

        req.on('timeout', () => {
            req.destroy();
            console.error('[xAI] Gemini API timeout');
            resolve(null);
        });

        req.write(payload);
        req.end();
    });
}

// ─── TEMPLATE-BASED FALLBACK ────────────────────────────────────────────────

function generateTemplateReport(ip, score, attackType, features, anomalousFeatures) {
    const anomalousKeys = Object.keys(anomalousFeatures || {});
    const topFeatures = anomalousKeys.slice(0, 3);
    const scorePercent = (score * 100).toFixed(1);

    // Attack-specific templates
    const templates = {
        worm: `User ${ip} exhibits behavior consistent with a network worm: elevated message rate (${features.msg_rate || 0}/sec), contact with ${features.unique_peers || 0} unique peers, and ${((features.file_transfer_ratio || 0) * 100).toFixed(0)}% file transfer ratio. This pattern indicates automated lateral movement attempting to spread malicious payloads across the mesh network.`,

        ddos: `User ${ip} is generating anomalous traffic volume consistent with a DDoS attack: message rate of ${features.msg_rate || 0}/sec with a burst score of ${features.burst_score || 0}x (normal: 1-4x). The sustained high-frequency traffic pattern suggests automated flooding designed to overwhelm network resources.`,

        exfiltration: `User ${ip} shows signs of data exfiltration: average payload entropy of ${features.avg_entropy || 0} (normal: 2-5, encrypted: 7+) with max payload size of ${features.max_payload_size || 0} bytes. High-entropy large payloads to a limited number of peers is a hallmark of encrypted data theft operations.`,

        apt_stealth: `User ${ip} exhibits Advanced Persistent Threat (APT) behavior: entropy variance of ${features.entropy_variance || 0} combined with connection churn rate of ${features.connection_churn || 0}. This mixed pattern of normal and anomalous traffic suggests a sophisticated attacker blending reconnaissance with data exfiltration.`,

        malware_delivery: `User ${ip} is delivering potentially malicious files: ${((features.dangerous_ext_ratio || 0) * 100).toFixed(0)}% of transferred files use dangerous extensions (.exe, .bat, .ps1). Combined with ${features.msg_rate || 0}/sec message rate at machine speed, this indicates automated malware distribution. The attack was caught by burst detection: 20+ events in under 3 seconds with inhuman timing gaps.`,

        suspicious: `User ${ip} triggered anomaly detection (score: ${scorePercent}%) with unusual behavioral metrics. ${topFeatures.length > 0 ? 'Elevated: ' + topFeatures.join(', ') + '.' : ''} The traffic pattern deviates from established baseline behavior and warrants investigation.`,

        unknown: `User ${ip} was flagged with a ${scorePercent}% anomaly score. Behavioral analysis detected deviations in ${topFeatures.length} key metrics${topFeatures.length > 0 ? ' (' + topFeatures.join(', ') + ')' : ''}. The pattern does not match a known attack signature but exceeds normal operational parameters.`
    };

    return templates[attackType] || templates['unknown'];
}

/**
 * Generate blast-radius-specific templates for each enforcement tier.
 */
function generateBlastRadiusReport(tier, ip, targetIp, attackType, score) {
    const scorePercent = (score * 100).toFixed(1);
    const templates = {
        1: `THREAT ACTOR IDENTIFIED: Node ${ip} has been classified as a hostile actor conducting a ${attackType || 'malicious'} attack (confidence: ${scorePercent}%). The node exhibited machine-speed message delivery (>20 events/3s), consistent with automated attack tooling. The node has been blacklisted and permanently disconnected from the NeuroNode mesh network.`,

        2: `QUARANTINE ACTIVE: Node ${ip} was the primary target of a ${attackType || 'network'} attack originating from ${targetIp || 'an unknown source'}. Anomaly score: ${scorePercent}%. All chat and file transfer capabilities have been temporarily suspended to prevent the attack from spreading through this node's connections. This is a protective measure — the user is a victim, not an attacker.`,

        3: `COLLATERAL PROTECTION: Your account has been placed in Slow Chat mode because you recently communicated with ${targetIp || 'a compromised node'}. A ${attackType || 'malicious'} attack was detected on the network (score: ${scorePercent}%). As a precaution, your messaging is rate-limited to 1 message per 30 seconds and script-type files (.exe, .bat, .ps1, .js, .py) are temporarily blocked. Normal access will be restored when the threat is cleared.`
    };
    return templates[tier] || `Network security event detected affecting node ${ip}. Anomaly score: ${scorePercent}%.`;
}


// ─── MAIN EXPORT ────────────────────────────────────────────────────────────

/**
 * Generate a threat intelligence report for a flagged user.
 *
 * @param {string} ip - The flagged user's IP
 * @param {number} score - Anomaly score [0, 1]
 * @param {string} attackType - Classified attack type
 * @param {object} features - Feature vector dict {name: value}
 * @param {object} anomalousFeatures - Features above normal {name: deviation}
 * @returns {Promise<{report: string, source: string}>}
 */
async function generateThreatReport(ip, score, attackType, features, anomalousFeatures) {
    // Check cache
    const cached = reportCache.get(ip);
    if (cached && (Date.now() - cached.timestamp) < REPORT_CACHE_TTL_MS) {
        return { report: cached.report, source: 'cached' };
    }

    let report = null;
    let source = 'template';

    // Try LLM first
    if (GEMINI_API_KEY) {
        try {
            const prompt = buildPrompt(ip, score, attackType, features, anomalousFeatures);
            report = await callGemini(prompt);
            if (report) {
                source = 'gemini_llm';
            }
        } catch (e) {
            console.error('[xAI] LLM generation failed, using template:', e.message);
        }
    }

    // Fallback to template
    if (!report) {
        report = generateTemplateReport(ip, score, attackType, features, anomalousFeatures);
        source = GEMINI_API_KEY ? 'template_fallback' : 'template';
    }

    // Cache the report
    reportCache.set(ip, { report, timestamp: Date.now() });

    return { report, source };
}

/**
 * Clear cached report for an IP (e.g., when quarantine is lifted).
 */
function clearReportCache(ip) {
    reportCache.delete(ip);
}

module.exports = {
    generateThreatReport,
    generateBlastRadiusReport,
    clearReportCache
};
