// Update public navigation using the existing server-side authentication session.
{
    const guestItems = document.querySelectorAll("[data-guest-nav]");
    const studentItem = document.querySelector("[data-student-nav]");

    // Only show the dashboard link when the server confirms authentication.
    function showStudentNavigation(authenticated) {
        guestItems.forEach(item => {
            item.classList.toggle("d-none", authenticated);
        });
        studentItem.classList.toggle("d-none", !authenticated);
    }

    // Check again on page restoration so logout is reflected in browser history.
    async function updateNavigation() {
        try {
            const response = await fetch("/api/me", {
                credentials: "same-origin",
                cache: "no-store"
            });

            showStudentNavigation(response.ok);
        } catch {
            // Leave the public links available if the server cannot be reached.
            showStudentNavigation(false);
        }
    }

    window.addEventListener("pageshow", updateNavigation);
}
