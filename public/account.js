(() => {
  const loginNav = document.getElementById("loginNav");
  const signupNav = document.getElementById("signupNav");
  const accountNav = document.getElementById("accountNav");
  const accountName = document.getElementById("accountName");
  const logoutLink = document.getElementById("logoutLink");

  fetch("/api/auth/me", { credentials: "same-origin" })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (!data || !data.user) return;
      loginNav.hidden = true;
      signupNav.hidden = true;
      accountNav.hidden = false;
      accountName.textContent = `Hi, ${data.user.name}`;
    })
    .catch(() => {});

  logoutLink.addEventListener("click", async (event) => {
    event.preventDefault();
    logoutLink.textContent = "Logging out...";
    try {
      const tokenResponse = await fetch("/api/csrf-token", { credentials: "same-origin" });
      if (!tokenResponse.ok) throw new Error("Could not start logout.");
      const { csrfToken } = await tokenResponse.json();
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRF-Token": csrfToken }
      });
      if (!response.ok) throw new Error("Logout failed.");
      location.reload();
    } catch {
      logoutLink.textContent = "Try logout again";
    }
  });
})();
