const STORAGE_KEY = "turkiye-gezi-notlari-v1";

let provinces = [];
let provinceData = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
let activeProvince = null;
let activeRating = 0;
let zoom = 1;
let placeFilter = "all";
const TURKEY_REGIONS = [
  { name: "Marmara", provinces: ["Balıkesir", "Bilecik", "Bursa", "Çanakkale", "Edirne", "İstanbul", "Kırklareli", "Kocaeli", "Sakarya", "Tekirdağ", "Yalova"] },
  { name: "Ege", provinces: ["Afyon", "Aydın", "Denizli", "İzmir", "Kütahya", "Manisa", "Muğla", "Uşak"] },
  { name: "Akdeniz", provinces: ["Adana", "Antalya", "Burdur", "Hatay", "Isparta", "Kahramanmaraş", "Mersin", "Osmaniye"] },
  { name: "İç Anadolu", provinces: ["Aksaray", "Ankara", "Çankırı", "Eskişehir", "Karaman", "Kayseri", "Kırıkkale", "Kırşehir", "Konya", "Nevşehir", "Niğde", "Sivas", "Yozgat"] },
  { name: "Karadeniz", provinces: ["Amasya", "Artvin", "Bartın", "Bayburt", "Bolu", "Çorum", "Düzce", "Giresun", "Gümüşhane", "Karabük", "Kastamonu", "Ordu", "Rize", "Samsun", "Sinop", "Tokat", "Trabzon", "Zonguldak"] },
  { name: "Doğu Anadolu", provinces: ["Ağrı", "Ardahan", "Bingöl", "Bitlis", "Elazığ", "Erzincan", "Erzurum", "Hakkari", "Iğdır", "Kars", "Malatya", "Muş", "Tunceli", "Van"] },
  { name: "Güneydoğu Anadolu", provinces: ["Adıyaman", "Batman", "Diyarbakır", "Gaziantep", "Kilis", "Mardin", "Siirt", "Şanlıurfa", "Şırnak"] }
];
const firebaseConfig = {
  apiKey: "AIzaSyDMkXvZbcaT5FK9Laekx23kPNrieXXS_C0",
  authDomain: "gezdigim-yerler-d30ae.firebaseapp.com",
  projectId: "gezdigim-yerler-d30ae",
  storageBucket: "gezdigim-yerler-d30ae.firebasestorage.app",
  messagingSenderId: "176475467991",
  appId: "1:176475467991:web:ca78f4bc3fe2970bf80092"
};
let auth = null;
let firestore = null;
let currentUser = null;
let workspaces = [];
let currentWorkspaceId = null;
let workspaceUnsubscribe = null;

if (window.firebase) {
  firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  firestore = firebase.firestore();
}

const mapGroup = document.getElementById("mapGroup");
const tooltip = document.getElementById("mapTooltip");
const drawer = document.getElementById("detailDrawer");
const backdrop = document.getElementById("drawerBackdrop");

async function init() {
  const response = await fetch("assets/turkiye.geojson");
  const geojson = await response.json();
  provinces = geojson.features.map(feature => feature.properties.name);

  const allCoordinates = geojson.features.flatMap(feature =>
    flattenCoordinates(feature.geometry.coordinates)
  );
  const lonValues = allCoordinates.map(c => c[0]);
  const latValues = allCoordinates.map(c => c[1]);
  const minLon = Math.min(...lonValues);
  const maxLon = Math.max(...lonValues);
  const minLat = Math.min(...latValues);
  const maxLat = Math.max(...latValues);

  const longitudeScale = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const width = 930;
  const height = 570;
  const left = 35;
  const top = 25;
  const scale = Math.min(
    width / ((maxLon - minLon) * longitudeScale),
    height / (maxLat - minLat)
  );

  function project([lon, lat]) {
    return [
      left + (lon - minLon) * longitudeScale * scale,
      top + (maxLat - lat) * scale
    ];
  }

  geojson.features.forEach(feature => {
    const name = feature.properties.name;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", geometryToPath(feature.geometry, project));
    path.setAttribute("data-name", name);
    path.setAttribute("tabindex", "0");
    path.setAttribute("aria-label", name);
    applyProvinceStatus(path, name);
    path.addEventListener("click", () => openDrawer(name));
    path.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") openDrawer(name);
    });
    path.addEventListener("mouseenter", event => showTooltip(event, name));
    path.addEventListener("mousemove", moveTooltip);
    path.addEventListener("mouseleave", hideTooltip);
    mapGroup.appendChild(path);

    const center = getGeometryCenter(feature.geometry);
    if (center) {
      const [x, y] = project(center);
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.setAttribute("x", x);
      label.setAttribute("y", y);
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("dominant-baseline", "middle");
      label.setAttribute("class", "province-label");
      label.setAttribute("data-name", name);
      label.textContent = name;
      label.addEventListener("click", () => openDrawer(name));
      label.addEventListener("mouseenter", event => showTooltip(event, name));
      label.addEventListener("mousemove", moveTooltip);
      label.addEventListener("mouseleave", hideTooltip);
      mapGroup.appendChild(label);
    }
  });

  updateStats();
  renderPlaces();
  bindEvents();
}

function flattenCoordinates(coordinates) {
  if (typeof coordinates[0] === "number") return [coordinates];
  return coordinates.flatMap(flattenCoordinates);
}

function getGeometryCenter(geometry) {
  const polygons = geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.coordinates;

  let largestRing = null;
  let largestArea = -1;

  polygons.forEach(polygon => {
    polygon.forEach(ring => {
      let twiceArea = 0;
      for (let i = 0; i < ring.length - 1; i++) {
        twiceArea += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      }
      const area = Math.abs(twiceArea);
      if (area > largestArea) {
        largestArea = area;
        largestRing = ring;
      }
    });
  });

  if (!largestRing || !largestRing.length) return null;

  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < largestRing.length - 1; i++) {
    const [x1, y1] = largestRing[i];
    const [x2, y2] = largestRing[i + 1];
    const cross = x1 * y2 - x2 * y1;
    twiceArea += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }

  if (Math.abs(twiceArea) < 1e-12) {
    const sum = largestRing.reduce((acc, point) => [acc[0] + point[0], acc[1] + point[1]], [0, 0]);
    return [sum[0] / largestRing.length, sum[1] / largestRing.length];
  }

  const factor = 1 / (3 * twiceArea);
  return [cx * factor, cy * factor];
}

function geometryToPath(geometry, project) {
  const polygons = geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.coordinates;

  return polygons.map(polygon =>
    polygon.map(ring => {
      const points = ring.map(point => project(point).join(","));
      return "M" + points.join(" L") + " Z";
    }).join(" ")
  ).join(" ");
}

function applyProvinceStatus(element, name) {
  element.classList.remove("visited", "planned");
  const status = provinceData[name]?.status;
  if (status) element.classList.add(status);

  const label = document.querySelector(`.province-label[data-name="${CSS.escape(name)}"]`);
  if (label) {
    label.classList.remove("visited", "planned");
    if (status) label.classList.add(status);
  }
}

function openDrawer(name) {
  activeProvince = name;
  const data = provinceData[name] || {};
  activeRating = data.rating || 0;
  document.getElementById("drawerTitle").textContent = name;
  document.getElementById("visitDate").value = data.date || "";
  document.getElementById("provinceNotes").value = data.notes || "";
  document.getElementById("visitedPlaces").value = data.visitedPlaces || "";
  document.getElementById("foodNotes").value = data.foodNotes || "";
  document.getElementById("positiveNotes").value = data.positiveNotes || "";
  document.getElementById("negativeNotes").value = data.negativeNotes || "";
  document.getElementById("repeatVisit").value = data.repeatVisit || "";
  document.getElementById("tipsNotes").value = data.tipsNotes || "";
  document.getElementById("googleMapsUrl").value = data.googleMapsUrl || "";

  document.querySelectorAll(".status-option").forEach(button => {
    button.classList.toggle("active", button.dataset.status === data.status);
  });
  renderRating();
  document.getElementById("deleteProvince").style.visibility = data.status ? "visible" : "hidden";
  drawer.classList.add("open");
  backdrop.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
}

function closeDrawer() {
  drawer.classList.remove("open");
  backdrop.classList.remove("open");
  drawer.setAttribute("aria-hidden", "true");
  activeProvince = null;
}

function bindEvents() {
  document.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });
  document.querySelectorAll(".status-option").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".status-option").forEach(item => item.classList.remove("active"));
      button.classList.add("active");
      if (!provinceData[activeProvince]) provinceData[activeProvince] = {};
      provinceData[activeProvince].status = button.dataset.status;
    });
  });
  document.querySelectorAll(".rating button").forEach(button => {
    button.addEventListener("click", () => {
      activeRating = Number(button.dataset.rating);
      renderRating();
    });
  });
  document.getElementById("saveProvince").addEventListener("click", saveProvince);
  document.getElementById("deleteProvince").addEventListener("click", deleteProvince);
  document.getElementById("drawerClose").addEventListener("click", closeDrawer);
  backdrop.addEventListener("click", closeDrawer);

  document.getElementById("searchInput").addEventListener("input", event => {
    const query = event.target.value.trim().toLocaleLowerCase("tr");
    document.querySelectorAll("#mapGroup path").forEach(path => {
      const name = path.dataset.name.toLocaleLowerCase("tr");
      const match = query && name.includes(query);
      path.classList.toggle("search-match", match);
      path.classList.toggle("dimmed", Boolean(query) && !match);
    });
  });

  document.getElementById("zoomIn").addEventListener("click", () => setZoom(zoom + 0.15));
  document.getElementById("zoomOut").addEventListener("click", () => setZoom(zoom - 0.15));
  document.getElementById("zoomReset").addEventListener("click", () => setZoom(1));

  document.querySelectorAll(".filter-tab").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".filter-tab").forEach(item => item.classList.remove("active"));
      button.classList.add("active");
      placeFilter = button.dataset.filter;
      renderPlaces();
    });
  });

  document.getElementById("resetButton").addEventListener("click", async () => {
    if (!currentUser) {
      showToast("Düzenlemek için Google ile giriş yap");
      return;
    }
    if (!confirm("Tüm gezilen ve gezilecek işaretleri sıfırlansın mı?")) return;
    provinceData = {};
    persist();
    if (currentUser && firestore) {
      try {
        const snapshot = await workspaceProvincesCollection().get();
        const batch = firestore.batch();
        snapshot.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
        showToast("Tüm kayıtlar silindi");
      } catch (error) {
        showToast("Buluttaki kayıtlar silinemedi");
      }
    }
  });

  document.getElementById("authButton").addEventListener("click", handleAuth);
  document.getElementById("placesButton").addEventListener("click", () => {
    const placesActive = document.getElementById("placesView").classList.contains("active");
    switchView(placesActive ? "map" : "places");
  });
  document.getElementById("copyTravelSummary").addEventListener("click", copyTravelSummary);
  document.getElementById("inviteButton").addEventListener("click", inviteCollaborator);
  document.getElementById("inviteModalClose").addEventListener("click", closeInviteModal);
  document.getElementById("inviteModalCancel").addEventListener("click", closeInviteModal);
  document.getElementById("inviteModalBackdrop").addEventListener("click", event => {
    if (event.target.id === "inviteModalBackdrop") closeInviteModal();
  });
  document.getElementById("inviteModalSave").addEventListener("click", saveInvite);
  document.getElementById("workspaceSelect").addEventListener("change", event => {
    switchWorkspace(event.target.value);
  });
  if (auth) {
    auth.onAuthStateChanged(async user => {
      currentUser = user;
      const authButton = document.getElementById("authButton");
      authButton.classList.toggle("authenticated", Boolean(user));
      authButton.title = user ? `${user.displayName || user.email} — çıkış yap` : "Google ile giriş yap";
      if (user) await loadUserWorkspaces();
      else {
        workspaces = [];
        updateWorkspacePicker();
      }
    });
  }
}

async function saveProvince() {
  if (!activeProvince) return;
  if (!currentUser) {
    showToast("Düzenlemek için Google ile giriş yap");
    return;
  }
  if (!provinceData[activeProvince]) provinceData[activeProvince] = {};
  const data = provinceData[activeProvince];
  data.status = document.querySelector(".status-option.active")?.dataset.status || data.status;
  data.date = document.getElementById("visitDate").value;
  data.notes = document.getElementById("provinceNotes").value.trim();
  data.visitedPlaces = document.getElementById("visitedPlaces").value.trim();
  data.foodNotes = document.getElementById("foodNotes").value.trim();
  data.positiveNotes = document.getElementById("positiveNotes").value.trim();
  data.negativeNotes = document.getElementById("negativeNotes").value.trim();
  data.repeatVisit = document.getElementById("repeatVisit").value;
  data.tipsNotes = document.getElementById("tipsNotes").value.trim();
  data.googleMapsUrl = document.getElementById("googleMapsUrl").value.trim();
  data.rating = activeRating;
  if (currentUser) {
    data.updatedBy = currentUser.displayName || currentUser.email || currentUser.uid;
  }
  persist();
  try {
    await saveProvinceToCloud(activeProvince, data);
  } catch (error) {
    showToast("Buluta kaydedilemedi");
  }
  closeDrawer();
  showToast("Kaydedildi");
}

async function deleteProvince() {
  if (!activeProvince) return;
  if (!currentUser) {
    showToast("Düzenlemek için Google ile giriş yap");
    return;
  }
  delete provinceData[activeProvince];
  persist();
  try {
    await saveProvinceToCloud(activeProvince, {});
  } catch (error) {
    showToast("Buluttan silinemedi");
  }
  closeDrawer();
  showToast("Kayıt silindi");
}

function persist() {
  const key = currentWorkspaceId ? STORAGE_KEY + ":" + currentWorkspaceId : STORAGE_KEY;
  localStorage.setItem(key, JSON.stringify(provinceData));
  document.querySelectorAll("#mapGroup path").forEach(path => applyProvinceStatus(path, path.dataset.name));
  updateStats();
  renderPlaces();
}

async function handleAuth() {
  if (!auth) {
    showToast("Giriş sistemi yüklenemedi");
    return;
  }
  if (auth.currentUser) {
    await auth.signOut();
    provinceData = {};
    persist();
    showToast("Çıkış yapıldı");
    return;
  }
  const provider = new firebase.auth.GoogleAuthProvider();
  try {
    await auth.signInWithPopup(provider);
    showToast("Google ile giriş yapıldı");
  } catch (error) {
    if (error.code === "auth/popup-blocked" || error.code === "auth/popup-closed-by-user") {
      await auth.signInWithRedirect(provider);
      return;
    }
    showToast("Giriş yapılamadı");
  }
}

function workspaceProvincesCollection() {
  if (!currentWorkspaceId) return null;
  return firestore.collection("workspaces").doc(currentWorkspaceId).collection("provinces");
}

async function loadUserWorkspaces() {
  if (!currentUser || !firestore) return;
  const email = (currentUser.email || "").toLowerCase();
  const ownRef = firestore.collection("workspaces").doc(currentUser.uid);
  await ownRef.set({
    ownerUid: currentUser.uid,
    ownerName: currentUser.displayName || currentUser.email,
    memberIds: firebase.firestore.FieldValue.arrayUnion(currentUser.uid),
    memberEmails: firebase.firestore.FieldValue.arrayUnion(email)
  }, { merge: true });

  const memberQuery = await firestore.collection("workspaces")
    .where("memberIds", "array-contains", currentUser.uid).get();
  const emailQuery = email
    ? await firestore.collection("workspaces").where("memberEmails", "array-contains", email).get()
    : null;

  const found = new Map();
  memberQuery.forEach(doc => found.set(doc.id, { id: doc.id, ...doc.data() }));
  if (emailQuery) {
    emailQuery.forEach(doc => found.set(doc.id, { id: doc.id, ...doc.data() }));
  }

  for (const workspace of found.values()) {
    if (workspace.memberEmails?.includes(email) && !workspace.memberIds?.includes(currentUser.uid)) {
      await firestore.collection("workspaces").doc(workspace.id).update({
        memberIds: firebase.firestore.FieldValue.arrayUnion(currentUser.uid)
      });
    }
  }

  workspaces = [...found.values()].sort((a, b) =>
    (a.ownerName || "").localeCompare(b.ownerName || "", "tr")
  );
  if (!found.has(currentUser.uid)) {
    workspaces.unshift({ id: currentUser.uid, ownerUid: currentUser.uid, ownerName: currentUser.displayName || currentUser.email, memberIds: [currentUser.uid] });
  }
  updateWorkspacePicker();
  switchWorkspace(currentWorkspaceId && workspaces.some(item => item.id === currentWorkspaceId)
    ? currentWorkspaceId
    : currentUser.uid);
}

function updateWorkspacePicker() {
  const select = document.getElementById("workspaceSelect");
  const inviteButton = document.getElementById("inviteButton");
  select.innerHTML = "";
  workspaces.forEach(workspace => {
    const option = document.createElement("option");
    option.value = workspace.id;
    option.textContent = workspace.ownerUid === currentUser?.uid
      ? "Benim haritam"
      : `${workspace.ownerName || "Paylaşılan harita"} haritası`;
    select.appendChild(option);
  });
  const visible = workspaces.length > 0;
  select.style.display = visible ? "block" : "none";
  inviteButton.style.display = visible ? "block" : "none";
  select.value = currentWorkspaceId || "";
  updateInviteButton();
}

function updateInviteButton() {
  const workspace = workspaces.find(item => item.id === currentWorkspaceId);
  document.getElementById("inviteButton").style.display =
    workspace && workspace.ownerUid === currentUser?.uid ? "block" : "none";
}

function switchWorkspace(workspaceId) {
  if (!workspaceId) return;
  currentWorkspaceId = workspaceId;
  updateInviteButton();
  if (workspaceUnsubscribe) workspaceUnsubscribe();
  const collection = workspaceProvincesCollection();
  if (!collection) return;
  workspaceUnsubscribe = collection.onSnapshot(snapshot => {
    provinceData = {};
    snapshot.forEach(doc => {
      provinceData[doc.id] = doc.data();
    });
    persist();
  }, () => {
    provinceData = JSON.parse(localStorage.getItem(STORAGE_KEY + ":" + workspaceId) || "{}");
    persist();
  });
  const select = document.getElementById("workspaceSelect");
  if (select) select.value = workspaceId;
}

async function inviteCollaborator() {
  if (!currentUser) {
    showToast("Önce Google ile giriş yap");
    return;
  }
  const workspace = workspaces.find(item => item.id === currentWorkspaceId);
  if (!workspace || workspace.ownerUid !== currentUser.uid) {
    showToast("Bu kişi ekleme yetkisi sadece harita sahibinde");
    return;
  }
  document.getElementById("inviteEmail").value = "";
  renderInviteMembers(workspace);
  document.getElementById("inviteModalBackdrop").classList.add("open");
  window.setTimeout(() => document.getElementById("inviteEmail").focus(), 100);
}

function closeInviteModal() {
  document.getElementById("inviteModalBackdrop").classList.remove("open");
}

function renderInviteMembers(workspace) {
  const list = document.getElementById("inviteMemberList");
  const emails = workspace.memberEmails || [];
  list.innerHTML = emails.length
    ? emails.map(email => `<div class="invite-member">${escapeHtml(email)}</div>`).join("")
    : `<div class="invite-member">${escapeHtml(currentUser.email || "")}</div>`;
}

async function saveInvite() {
  const email = document.getElementById("inviteEmail").value.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    showToast("Geçerli bir e-posta gir");
    return;
  }
  if (email === (currentUser.email || "").toLowerCase()) {
    showToast("Kendi hesabını tekrar eklemene gerek yok");
    return;
  }
  try {
    await firestore.collection("workspaces").doc(currentWorkspaceId).update({
      memberEmails: firebase.firestore.FieldValue.arrayUnion(email)
    });
    const snapshot = await firestore.collection("workspaces").doc(currentWorkspaceId).get();
    const workspace = { id: snapshot.id, ...snapshot.data() };
    const index = workspaces.findIndex(item => item.id === workspace.id);
    if (index >= 0) workspaces[index] = workspace;
    renderInviteMembers(workspace);
    document.getElementById("inviteEmail").value = "";
    closeInviteModal();
    showToast(`${email} haritaya davet edildi`);
  } catch (error) {
    showToast("Davet eklenemedi");
  }
}

async function saveProvinceToCloud(name, data) {
  if (!currentUser || !firestore) return;
  const collection = workspaceProvincesCollection();
  if (!collection) return;
  if (Object.keys(data).length === 0) {
    await collection.doc(name).delete();
  } else {
    await collection.doc(name).set(data);
  }
}

function updateStats() {
  const entries = Object.values(provinceData).filter(item => item.status);
  const visited = entries.filter(item => item.status === "visited").length;
  const planned = entries.filter(item => item.status === "planned").length;
  const percent = Math.round((visited / 81) * 100);
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  setText("visitedText", visited);
  setText("percentText", "%" + percent);
  const progressBar = document.getElementById("progressBar");
  if (progressBar) progressBar.style.width = percent + "%";
  const navCount = document.getElementById("navCount");
  if (navCount) navCount.textContent = visited;
  setText("allCount", visited + planned);
  setText("visitedCount", visited);
  setText("plannedCount", planned);
  renderRegionStats();
}

function renderRegionStats() {
  const container = document.getElementById("regionStats");
  if (!container) return;

  container.innerHTML = TURKEY_REGIONS.map(region => {
    const regionProvinces = region.provinces.filter(name => provinces.includes(name));
    const visited = regionProvinces.filter(name => provinceData[name]?.status === "visited").length;
    const planned = regionProvinces.filter(name => provinceData[name]?.status === "planned").length;
    const percent = regionProvinces.length ? Math.round((visited / regionProvinces.length) * 100) : 0;
    return `<article class="region-card">
      <div class="region-card-heading"><h3>${region.name}</h3><strong>%${percent}</strong></div>
      <div class="region-progress-track" role="progressbar" aria-label="${region.name} gezilen iller" aria-valuenow="${visited}" aria-valuemin="0" aria-valuemax="${regionProvinces.length}">
        <div style="width:${percent}%"></div>
      </div>
      <div class="region-card-meta"><span><strong>${visited}</strong> / ${regionProvinces.length} il gezildi</span><span>${planned} gezilecek</span></div>
    </article>`;
  }).join("");
}

function renderRating() {
  document.querySelectorAll(".rating button").forEach(button => {
    button.classList.toggle("active", Number(button.dataset.rating) <= activeRating);
  });
}

function switchView(view) {
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.view === view));
  document.getElementById("mapView").classList.toggle("active", view === "map");
  document.getElementById("placesView").classList.toggle("active", view === "places");
  document.getElementById("pageTitle").textContent = view === "map" ? "Türkiye Haritası" : "Gezdiklerim";
}

function renderPlaces() {
  const grid = document.getElementById("placesGrid");
  const entries = provinces
    .filter(name => provinceData[name]?.status)
    .filter(name => placeFilter === "all" || provinceData[name].status === placeFilter)
    .sort((a, b) => a.localeCompare(b, "tr"));

  grid.innerHTML = entries.length ? entries.map(name => {
    const data = provinceData[name];
    const statusText = data.status === "visited" ? "Gezildi" : "Gezilecek";
    const notes = data.positiveNotes || data.visitedPlaces || data.notes || "Henüz not eklenmedi.";
    const date = data.date ? new Date(data.date + "T00:00:00").toLocaleDateString("tr-TR", { day:"numeric", month:"short", year:"numeric" }) : "Tarih eklenmedi";
    const stars = data.rating ? "★".repeat(data.rating) : "☆";
    return `<button class="place-card" data-name="${name}">
      <div class="place-card-head"><h3>${name}</h3><span class="place-status ${data.status}">${statusText}</span></div>
      <p>${escapeHtml(notes)}</p>
      <div class="place-card-meta"><span>${date}</span><span class="stars">${stars}</span></div>
    </button>`;
  }).join("") : `<div style="grid-column:1/-1;color:#949d97;font-size:12px;padding:40px;text-align:center;">Bu filtrede kayıt bulunmuyor.</div>`;

  grid.querySelectorAll(".place-card").forEach(card => {
    card.addEventListener("click", () => openDrawer(card.dataset.name));
  });
}

async function copyTravelSummary() {
  const visited = provinces
    .filter(name => provinceData[name]?.status === "visited")
    .sort((a, b) => a.localeCompare(b, "tr"));
  const planned = provinces
    .filter(name => provinceData[name]?.status === "planned")
    .sort((a, b) => a.localeCompare(b, "tr"));
  const formatList = names => names.length ? names.join(", ") : "Henüz eklenmedi";
  const summary = [
    "Türkiye gezi durumum:",
    `Gezdiğim iller (${visited.length}): ${formatList(visited)}`,
    `Gitmeyi planladığım iller (${planned.length}): ${formatList(planned)}`
  ].join("\n");

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(summary);
    } else {
      const textArea = document.createElement("textarea");
      textArea.value = summary;
      textArea.setAttribute("readonly", "");
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      document.body.appendChild(textArea);
      textArea.select();
      const copied = document.execCommand("copy");
      textArea.remove();
      if (!copied) throw new Error("Clipboard copy command was rejected");
    }
    showToast("Gezi özeti panoya kopyalandı");
  } catch (error) {
    showToast("Kopyalanamadı; tarayıcı pano iznini kontrol et");
  }
}

function setZoom(value) {
  zoom = Math.max(0.8, Math.min(2.5, value));
  document.getElementById("turkeyMap").style.transform = `scale(${zoom})`;
}

function showTooltip(event, name) {
  tooltip.textContent = name;
  tooltip.style.display = "block";
  moveTooltip(event);
}
function moveTooltip(event) {
  tooltip.style.left = (event.clientX + 12) + "px";
  tooltip.style.top = (event.clientY + 12) + "px";
}
function hideTooltip() {
  tooltip.style.display = "none";
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 1800);
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" })[char]);
}

init();
