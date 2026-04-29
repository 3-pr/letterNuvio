/**
 * LetterNuvio — Background Service Worker
 * Handles Nuvio library API calls via Supabase RPC.
 */

const NUVIO_REST_API = "https://dpyhjjcoabcglfmgecug.supabase.co/rest/v1";
const NUVIO_API_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRweWhqamNvYWJjZ2xmbWdlY3VnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA3ODYyNDcsImV4cCI6MjA4NjM2MjI0N30.U-3QSNDdpsnvRk_7ZL419AFTOtggHJJcmkodxeXjbkg";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "addToNuvio") {
    handleAddToNuvio(message.item).then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err.message });
    });
    return true; 
  }
});

async function handleAddToNuvio(item) {
  const { nuvioAuth } = await chrome.storage.local.get("nuvioAuth");
  
  if (!nuvioAuth?.access_token) {
    return { success: false, error: "unauthorized" };
  }

  const profileId = nuvioAuth.profile_id || 1;

  try {
    // 1. Pull current library
    let currentItems = [];
    try {
      const pullRes = await fetch(`${NUVIO_REST_API}/rpc/sync_pull_library`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": NUVIO_API_KEY,
          "Authorization": `Bearer ${nuvioAuth.access_token}`
        },
        body: JSON.stringify({ p_profile_id: profileId }),
      });

      if (pullRes.ok) {
        const data = await pullRes.json();
        currentItems = Array.isArray(data) ? data : [];
      }
    } catch (pullErr) {
      console.error("Pull failed, assuming empty library:", pullErr);
    }

    // 2. Format that matches database schema (content_id, content_type)
    const nuvioItem = {
      id: item.id.replace(/^imdb:/, ""), // For app compatibility
      content_id: item.id.replace(/^imdb:/, ""), // For DB constraint
      type: item.type,
      content_type: item.type,
      name: item.name,
      year: item.year ? parseInt(item.year, 10) : null,
      poster: item.poster,
      added_at: Date.now()
    };

    // 3. Merge: Avoid duplicates, handle both legacy and new field names
    const updatedItems = currentItems.filter(i => (i.id || i.content_id) !== nuvioItem.id);
    updatedItems.push(nuvioItem);

    // 4. Push full library
    const pushRes = await fetch(`${NUVIO_REST_API}/rpc/sync_push_library`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": NUVIO_API_KEY,
        "Authorization": `Bearer ${nuvioAuth.access_token}`
      },
      body: JSON.stringify({
        p_profile_id: profileId,
        p_items: updatedItems
      }),
    });

    if (!pushRes.ok) {
      const errorData = await pushRes.json().catch(() => ({}));
      const errorMsg = errorData.message || errorData.msg || pushRes.statusText;
      
      console.warn("Full sync failed:", errorMsg);
      
      // Fallback
      const fallbackRes = await fetch(`${NUVIO_REST_API}/rpc/sync_push_library`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": NUVIO_API_KEY,
          "Authorization": `Bearer ${nuvioAuth.access_token}`
        },
        body: JSON.stringify({
          p_profile_id: profileId,
          p_items: [nuvioItem]
        }),
      });
      
      if (!fallbackRes.ok) {
        const fbErrorData = await fallbackRes.json().catch(() => ({}));
        throw new Error(fbErrorData.message || fbErrorData.msg || "Server rejected item");
      }
    }

    return { success: true };
  } catch (err) {
    console.error("Sync error:", err);
    if (err.message.includes("jwt expired") || err.message.includes("401")) {
      return { success: false, error: "unauthorized" };
    }
    return { success: false, error: err.message };
  }
}
