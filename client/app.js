async function checkServer() {
  const status = document.querySelector("#server-status");
  const detail = document.querySelector("#server-detail");

  try {
    const response = await fetch("/health", { cache: "no-store" });
    if (!response.ok) throw new Error("Réponse serveur invalide");
    const data = await response.json();

    if (data.project !== "CAT KILLEUR" || data.status !== "ok") {
      throw new Error("Réponse inattendue");
    }

    status.textContent = "Serveur connecté";
    detail.textContent = "La base technique répond correctement. Le développement du jeu peut continuer.";
  } catch {
    status.textContent = "Serveur non connecté";
    detail.textContent = "La page est chargée, mais le serveur n'a pas encore répondu.";
  }
}

checkServer();
