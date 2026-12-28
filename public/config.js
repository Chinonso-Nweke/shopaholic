// Local development talks to the same server. The live site talks to the hosted API.
window.OJA_API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "" : "https://shopaholic-api-85zf.onrender.com";
