/**
 * LetterNuvio — Popup Script
 */

const NUVIO_AUTH_API = "https://api.nuvio.tv/auth/v1";
const NUVIO_API_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzgxNTIxMzQ2LCJleHAiOjE5MzkyMDEzNDZ9.tmQaj682pwzehpqlgCDMnySOqiUvpgRbrE43T4VJpDI";

const viewLogin = document.getElementById("view-login");
const viewAccount = document.getElementById("view-account");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const loginBtnText = document.getElementById("login-btn-text");
const loginSpinner = document.getElementById("login-spinner");
const accountEmail = document.getElementById("account-email");
const logoutBtn = document.getElementById("logout-btn");
const refreshBtn = document.getElementById("refresh-btn");
const refreshBtnText = document.getElementById("refresh-btn-text");
const refreshSpinner = document.getElementById("refresh-spinner");
const accountError = document.getElementById("account-error");
const accountExpiry = document.getElementById("account-expiry");
const profileSelect = document.getElementById("profile-select");

let countdownInterval;

async function init() {
  const { nuvioAuth } = await chrome.storage.local.get("nuvioAuth");
  if (nuvioAuth?.access_token && nuvioAuth?.email) {
    showAccountView(nuvioAuth.email, nuvioAuth.expires_at, nuvioAuth.profile_id);
  } else {
    showLoginView();
  }
}

function showLoginView() {
  viewLogin.style.display = "block";
  viewAccount.style.display = "none";
  if (countdownInterval) clearInterval(countdownInterval);
}

function showAccountView(email, expiresAt, profileId = 1) {
  viewLogin.style.display = "none";
  viewAccount.style.display = "block";
  accountEmail.textContent = email;
  if (profileSelect) profileSelect.value = profileId;

  if (countdownInterval) clearInterval(countdownInterval);

  const updateCountdown = () => {
    const now = Date.now();
    const diff = expiresAt - now;

    if (diff <= 0) {
      accountExpiry.textContent = "Session Expired";
      accountExpiry.style.color = "#ff4444";
      clearInterval(countdownInterval);
      return;
    }

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0 || hours > 0) parts.push(`${minutes}m`);
    parts.push(`${seconds}s`);

    accountExpiry.textContent = `Session expires in: ${parts.join(" ")}`;
    accountExpiry.style.color = hours === 0 && minutes < 5 ? "#ffaa00" : "#777";
  };

  if (expiresAt) {
    updateCountdown();
    countdownInterval = setInterval(updateCountdown, 1000);
  } else {
    accountExpiry.textContent = "";
  }
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  setLoading(true);
  loginError.style.display = "none";

  try {
    const res = await fetch(`${NUVIO_AUTH_API}/token?grant_type=password`, {
      method: "POST",
      headers: { 
        "Content-Type": "application/json",
        "apikey": NUVIO_API_KEY
      },
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();

    if (data.error || !data.access_token) {
      throw new Error(data.error_description || data.error || "Login failed");
    }

    const expiresAt = Date.now() + (data.expires_in * 1000);

    // In a real Supabase scenario, we might want to get the profile_id too.
    // For now, we'll store the access_token and email.
    await chrome.storage.local.set({
      nuvioAuth: { 
        access_token: data.access_token, 
        refresh_token: data.refresh_token,
        email,
        profile_id: 1,
        expires_at: expiresAt
      },
    });

    showAccountView(email, expiresAt, 1);
  } catch (err) {
    loginError.textContent = err.message;
    loginError.style.display = "block";
  } finally {
    setLoading(false);
  }
});

logoutBtn.addEventListener("click", async () => {
  await chrome.storage.local.remove("nuvioAuth");
  showLoginView();
});

refreshBtn.addEventListener("click", async () => {
  setRefreshing(true);
  accountError.style.display = "none";

  try {
    const { nuvioAuth } = await chrome.storage.local.get("nuvioAuth");
    if (!nuvioAuth?.refresh_token) {
      throw new Error("No refresh token found. Please sign out and sign in again.");
    }

    const res = await fetch(`${NUVIO_AUTH_API}/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { 
        "Content-Type": "application/json",
        "apikey": NUVIO_API_KEY
      },
      body: JSON.stringify({ refresh_token: nuvioAuth.refresh_token }),
    });

    const data = await res.json();

    if (data.error || !data.access_token) {
      throw new Error(data.error_description || data.error || "Session refresh failed");
    }

    const expiresAt = Date.now() + (data.expires_in * 1000);

    // Update storage with new tokens
    await chrome.storage.local.set({
      nuvioAuth: { 
        ...nuvioAuth,
        access_token: data.access_token, 
        refresh_token: data.refresh_token,
        expires_at: expiresAt
      },
    });

    showAccountView(nuvioAuth.email, expiresAt, nuvioAuth.profile_id);

    // Success feedback
    refreshBtnText.textContent = "Session Updated!";
    setTimeout(() => {
      refreshBtnText.textContent = "Refresh Session";
    }, 2000);

  } catch (err) {
    accountError.textContent = err.message;
    accountError.style.display = "block";
    
    if (err.message.includes("invalid_grant") || err.message.includes("expired")) {
      accountError.textContent = "Session expired. Please log in again.";
    }
  } finally {
    setRefreshing(false);
  }
});

function setLoading(loading) {
  loginBtnText.textContent = loading ? "Signing in..." : "Sign In to Nuvio";
  loginSpinner.style.display = loading ? "inline-block" : "none";
}

function setRefreshing(loading) {
  refreshBtnText.textContent = loading ? "Refreshing..." : "Refresh Session";
  refreshSpinner.style.display = loading ? "inline-block" : "none";
  refreshBtn.disabled = loading;
}

if (profileSelect) {
  profileSelect.addEventListener("change", async (e) => {
    const { nuvioAuth } = await chrome.storage.local.get("nuvioAuth");
    if (nuvioAuth) {
      await chrome.storage.local.set({
        nuvioAuth: { 
          ...nuvioAuth,
          profile_id: parseInt(e.target.value)
        }
      });
    }
  });
}

init();
