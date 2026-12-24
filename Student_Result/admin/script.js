/* =========================================================
   Student Portal Administration
   Frontend JavaScript
   ========================================================= */

/*
 * Replace this placeholder with your deployed Google Apps
 * Script Web App URL ending in /exec.
 */
const API_URL = "https://script.google.com/macros/s/AKfycbx0qjSIzPfWQDxXh26eG12Wf3lnPaZRmYIk_S3CPlmizh7UiUogUV67QOZBQU5nBopgnA/exec";

let adminToken = "";
let role = "";
let selected = null;


/* =========================
   API COMMUNICATION
   ========================= */

async function api(action, data = {}) {
    const response = await fetch(API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
            action,
            ...data
        })
    });

    if (!response.ok) {
        throw new Error(`Server request failed (${response.status}).`);
    }

    return response.json();
}


/* =========================
   MESSAGE DISPLAY
   ========================= */

function showMessage(elementId, message, type = "danger") {
    const container = document.getElementById(elementId);
    const alert = document.createElement("div");

    alert.className = `alert alert-${type} py-2`;
    alert.textContent = String(message);

    container.replaceChildren(alert);
}

function clearMessage(elementId) {
    document.getElementById(elementId).replaceChildren();
}


/* =========================
   ADMINISTRATOR LOGIN
   ========================= */

async function handleLogin() {
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;

    if (!username || !password) {
        showMessage("loginMsg", "Enter your username and password.");
        return;
    }

    const button = document.getElementById("loginBtn");
    button.disabled = true;

    try {
        clearMessage("loginMsg");

        const data = await api("adminLogin", {
            username,
            password
        });

        if (data.error) {
            showMessage("loginMsg", data.error);
            return;
        }

        if (!data.token || !data.role) {
            showMessage("loginMsg", "The server returned an invalid login response.");
            return;
        }

        adminToken = data.token;
        role = data.role;

        document.getElementById("login").classList.add("d-none");
        document.getElementById("dashboard").classList.remove("d-none");
        document.getElementById("logout").classList.remove("d-none");

        if (role === "SUPER_ADMIN") {
            document.getElementById("superPanel").classList.remove("d-none");
            await loadUsers();
        }

        await loadRequests();
    } catch (error) {
        showMessage("loginMsg", error.message || "Unable to sign in.");
    } finally {
        button.disabled = false;
    }
}


/* =========================
   LOAD VERIFICATION REQUESTS
   ========================= */

async function loadRequests() {
    try {
        const data = await api("adminListRequests", {
            adminToken
        });

        if (data.error) {
            showMessage("msg", data.error);
            return;
        }

        const tableBody = document.getElementById("requests");
        tableBody.replaceChildren();

        const requests = data.requests || [];

        requests.forEach(request => {
            const row = document.createElement("tr");

            const studentCell = document.createElement("td");
            studentCell.textContent = request.studentId ?? "";

            const courseCell = document.createElement("td");
            courseCell.textContent = request.courseSheet ?? "";

            const statusCell = document.createElement("td");
            const statusBadge = document.createElement("span");

            statusBadge.className = "badge text-bg-secondary";
            statusBadge.textContent = request.status ?? "";
            statusCell.appendChild(statusBadge);

            const actionCell = document.createElement("td");
            const reviewButton = document.createElement("button");

            reviewButton.type = "button";
            reviewButton.className = "btn btn-sm btn-outline-primary";
            reviewButton.textContent = "Review";
            reviewButton.addEventListener("click", () => {
                selectRequest(request);
            });

            actionCell.appendChild(reviewButton);
            row.append(studentCell, courseCell, statusCell, actionCell);
            tableBody.appendChild(row);
        });

        if (requests.length === 0) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 4;
            cell.className = "text-center text-secondary";
            cell.textContent = "No pending/rejected requests.";

            row.appendChild(cell);
            tableBody.appendChild(row);
        }
    } catch (error) {
        showMessage("msg", error.message || "Could not load requests.");
    }
}


/* =========================
   SELECT AND VIEW REQUEST
   ========================= */

async function selectRequest(request) {
    selected = request;

    document.getElementById("selectedInfo").textContent =
        `Request: ${request.requestId} | ` +
        `Student: ${request.studentId} | ` +
        `Course: ${request.courseSheet} | ` +
        `Status: ${request.status}`;

    const approveButton = document.getElementById("approve");
    const rejectButton = document.getElementById("reject");
    const photo = document.getElementById("photo");

    approveButton.disabled = true;
    rejectButton.disabled = true;
    photo.classList.add("d-none");
    photo.removeAttribute("src");

    try {
        const data = await api("adminGetPhoto", {
            adminToken,
            requestId: request.requestId
        });

        if (data.error) {
            showMessage("msg", data.error);
            return;
        }

        if (!data.mimeType || !data.base64) {
            showMessage("msg", "The server did not return a valid photo.");
            return;
        }

        // Only allow expected image MIME types.
        if (!["image/jpeg", "image/png", "image/webp"].includes(data.mimeType)) {
            showMessage("msg", "Unsupported image format.");
            return;
        }

        photo.src = `data:${data.mimeType};base64,${data.base64}`;
        photo.classList.remove("d-none");

        const canReview = request.status === "PENDING";
        approveButton.disabled = !canReview;
        rejectButton.disabled = !canReview;
    } catch (error) {
        showMessage("msg", error.message || "Could not load student photo.");
    }
}


/* =========================
   APPROVE OR REJECT REQUEST
   ========================= */

async function reviewRequest(decision) {
    if (!selected) {
        showMessage("msg", "Select a request first.");
        return;
    }

    const approveButton = document.getElementById("approve");
    const rejectButton = document.getElementById("reject");

    approveButton.disabled = true;
    rejectButton.disabled = true;

    try {
        const data = await api("adminReviewRequest", {
            adminToken,
            requestId: selected.requestId,
            rowVersion: selected.rowVersion,
            decision,
            notes: document.getElementById("notes").value.trim()
        });

        if (data.error) {
            showMessage("msg", data.error);
            return;
        }

        showMessage("msg", "Request updated successfully.", "success");

        selected = null;

        document.getElementById("selectedInfo").textContent =
            "Select a request.";

        document.getElementById("photo").classList.add("d-none");
        document.getElementById("photo").removeAttribute("src");
        document.getElementById("notes").value = "";

        await loadRequests();
    } catch (error) {
        showMessage("msg", error.message || "Could not update request.");
    } finally {
        approveButton.disabled = true;
        rejectButton.disabled = true;
    }
}


/* =========================
   ADMIN ACCOUNT MANAGEMENT
   SUPER ADMIN ONLY
   ========================= */

async function loadUsers() {
    try {
        const data = await api("adminListUsers", {
            adminToken
        });

        if (data.error) {
            showMessage("msg", data.error);
            return;
        }

        const usersContainer = document.getElementById("users");
        usersContainer.replaceChildren();

        (data.users || []).forEach(user => {
            const row = document.createElement("div");

            row.className = "d-flex justify-content-between align-items-center border-top py-2";

            const userInfo = document.createElement("span");
            userInfo.textContent =
                `${user.username} — ${user.role} — ${user.status}`;

            const statusButton = document.createElement("button");
            statusButton.type = "button";
            statusButton.className = user.status === "ACTIVE"
                ? "btn btn-sm btn-outline-danger"
                : "btn btn-sm btn-outline-success";

            statusButton.textContent = user.status === "ACTIVE"
                ? "Disable"
                : "Enable";

            statusButton.addEventListener("click", () => {
                changeUserStatus(user.adminId, user.status);
            });

            row.append(userInfo, statusButton);
            usersContainer.appendChild(row);
        });
    } catch (error) {
        showMessage("msg", error.message || "Could not load administrator accounts.");
    }
}


async function changeUserStatus(adminId, currentStatus) {
    const newStatus = currentStatus === "ACTIVE"
        ? "DISABLED"
        : "ACTIVE";

    try {
        const data = await api("adminChangeUserStatus", {
            adminToken,
            adminId,
            status: newStatus
        });

        if (data.error) {
            showMessage("msg", data.error);
            return;
        }

        showMessage("msg", "Administrator account status updated.", "success");
        await loadUsers();
    } catch (error) {
        showMessage("msg", error.message || "Could not update account status.");
    }
}


async function createAdmin() {
    const username = document.getElementById("newUser").value.trim();
    const password = document.getElementById("newUserPw").value;
    const newRole = document.getElementById("newRole").value;

    if (!username || !password) {
        showMessage("msg", "Enter a username and password.");
        return;
    }

    if (password.length < 10) {
        showMessage("msg", "Password must contain at least 10 characters.");
        return;
    }

    const button = document.getElementById("createAdmin");
    button.disabled = true;

    try {
        const data = await api("adminCreateUser", {
            adminToken,
            username,
            password,
            role: newRole
        });

        if (data.error) {
            showMessage("msg", data.error);
            return;
        }

        showMessage("msg", "Admin account created.", "success");

        document.getElementById("newUser").value = "";
        document.getElementById("newUserPw").value = "";

        await loadUsers();
    } catch (error) {
        showMessage("msg", error.message || "Could not create administrator account.");
    } finally {
        button.disabled = false;
    }
}


/* =========================
   ADMINISTRATOR LOGOUT
   ========================= */

async function handleLogout() {
    const button = document.getElementById("logout");
    button.disabled = true;

    try {
        await api("adminLogout", {
            adminToken
        });

        adminToken = "";
        role = "";
        selected = null;

        window.location.reload();
    } catch (error) {
        showMessage("msg", error.message || "Logout failed. Try again.");
        button.disabled = false;
    }
}


/* =========================
   EVENT LISTENERS
   ========================= */

document.getElementById("loginBtn")
    .addEventListener("click", handleLogin);

document.getElementById("refresh")
    .addEventListener("click", loadRequests);

document.getElementById("approve")
    .addEventListener("click", () => reviewRequest("APPROVE"));

document.getElementById("reject")
    .addEventListener("click", () => reviewRequest("REJECT"));

document.getElementById("createAdmin")
    .addEventListener("click", createAdmin);

document.getElementById("logout")
    .addEventListener("click", handleLogout);
