(() => {
  const params = new URLSearchParams(location.search);
  let mode = params.get("mode") === "signup" ? "signup" : "login";
  const form = document.getElementById("authForm");
  const message = document.getElementById("message");
  const nameField = document.getElementById("nameField");
  const confirmField = document.getElementById("confirmField");
  const nameInput = document.getElementById("name");
  const confirmInput = document.getElementById("confirmPassword");
  const passwordInput = document.getElementById("password");
  const submitButton = document.getElementById("submitButton");

  function render() {
    const signup = mode === "signup";
    document.getElementById("heading").textContent = signup ? "Create account" : "Welcome back";
    document.getElementById("subtitle").textContent = signup
      ? "Register to create your portfolio account."
      : "Log in to your account.";
    nameField.classList.toggle("hidden", !signup);
    confirmField.classList.toggle("hidden", !signup);
    nameInput.required = signup;
    confirmInput.required = signup;
    passwordInput.autocomplete = signup ? "new-password" : "current-password";
    submitButton.textContent = signup ? "Create account" : "Log in";
    document.getElementById("switchText").innerHTML = signup
      ? `Already have an account? <a href="?mode=login">Log in</a>`
      : `Don't have an account? <a href="?mode=signup">Sign up</a>`;
  }
  function showMessage(text, type) {
    message.textContent = text;
    message.className = "message " + type;
  }

  render();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    message.className = "message";
    if (mode === "signup" && passwordInput.value !== confirmInput.value) {
      showMessage("The passwords do not match.", "error");
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = "Please wait...";
    try {
      const csrfResponse = await fetch("/api/csrf-token", { credentials: "same-origin" });
      if (!csrfResponse.ok) throw new Error("Could not start a secure session. Please refresh and try again.");
      const csrf = await csrfResponse.json();
      const endpoint = mode === "signup" ? "/api/auth/register" : "/api/auth/login";
      const payload = {
        email: document.getElementById("email").value.trim(),
        password: passwordInput.value
      };
      if (mode === "signup") payload.name = nameInput.value.trim();

      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: {"Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken},
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Request failed. Please try again.");
      showMessage(mode === "signup" ? "Account created successfully. You are now logged in." : "Login successful.", "success");
      setTimeout(() => location.assign("/"), 700);
    } catch (error) {
      showMessage(error.message || "Something went wrong.", "error");
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = mode === "signup" ? "Create account" : "Log in";
    }
  });
})();
