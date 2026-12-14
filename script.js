// --- CONFIGURACIÓN DE FIREBASE (PROYECTO CENTRAL: MetroL2-IAM-Central) ---
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyC1XakVAZLUDq3-240Q_KoYYPU5JKCTjzs",
    authDomain: "metrol2-iam-central.firebaseapp.com",
    projectId: "metrol2-iam-central",
    storageBucket: "metrol2-iam-central.firebasestorage.app",
    messagingSenderId: "78845391762",
    appId: "1:78845391762:web:d64611cd7c4ef65a24074b"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

const REPO_ACTUAL = "Entregas-anticipadas";
const STORAGE_KEY_DISCLAIMER = "ccm2l_entregas_anticipadas_disclaimer_accepted_v1";

let usuarioActualGlobal = null;
let map = null;
let capaMapaGris = null;
let capaMapaSatelite = null;
let grupoPoligonos = null;
let grupoMarcadoresIDs = null;
let grupoLineasMetro = null;

let mapaDatosSheets = {};  
let datosGlobalesCSV = [];
let geojsonDataGlobal = null;
let filtroActualGlobal = 'todos';
let estructurasUnicasMap = new Map(); 
let marcadoresMapIndex = {}; 

const urlCSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSz_DsP2CT07FaYNRe4MIX7cO25I01gUb9e_aboGNrIHyBzHiVCX-Ea800l6R76rQ/pub?gid=814807134&single=true&output=csv";  

// Control de flujo inicial de Autenticación IAM
document.addEventListener("DOMContentLoaded", () => {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            usuarioActualGlobal = user;
            ocultarModalLogin();
            await validarPermisosYDisclaimer(user);
        } else {
            usuarioActualGlobal = null;
            mostrarModalLogin();
        }
    });
});

window.loginConGoogle = async function() {
    try {
        await signInWithPopup(auth, googleProvider);
    } catch (err) {
        console.error("Error en Google Auth:", err);
        alert("No se pudo completar el inicio de sesión con Google.");
    }
};

window.loginConCorreoPassword = async function() {
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value.trim();

    if (!email || !password) {
        alert("Por favor ingrese su correo corporativo y contraseña.");
        return;
    }

    try {
        await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
        console.error("Error en Login corporativo:", err);
        alert("Credenciales incorrectas o usuario no registrado.");
    }
};

function mostrarModalLogin() {
    const modal = document.getElementById('login-modal');
    if (modal) modal.style.display = 'flex';
}

function ocultarModalLogin() {
    const modal = document.getElementById('login-modal');
    if (modal) modal.style.display = 'none';
}

async function validarPermisosYDisclaimer(user) {
    const emailUser = user.email.toLowerCase().trim();

    if (emailUser === "zebaxx@gmail.com" || emailUser === "vcasasp@ccmetrolima.com") {
        verificarDisclaimerUsuario();
        inicializarEstructuraMapaSiEsNecesario();
        return;
    }

    try {
        const docRef = doc(db, "usuarios", emailUser);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
            const datosUsuario = docSnap.data();
            const esAdmin = datosUsuario.es_admin || false;
            const reposPermitidos = datosUsuario.repositorios_permitidos || datosUsuario.permisos_escritura || [];

            let usuarioAutorizado = (esAdmin || reposPermitidos.includes("todos") || reposPermitidos.includes(REPO_ACTUAL));

            if (usuarioAutorizado) {
                verificarDisclaimerUsuario();
                inicializarEstructuraMapaSiEsNecesario();
            } else {
                restringirAccesoNoAutorizado();
            }
        } else {
            restringirAccesoNoAutorizado();
        }
    } catch (error) {
        console.error("Error al validar contra Firestore:", error);
        restringirAccesoNoAutorizado();
    }
}

function verificarDisclaimerUsuario() {
    if (!localStorage.getItem(STORAGE_KEY_DISCLAIMER)) {
        mostrarDisclaimer();
    } else {
        ocultarDisclaimer();
    }
}

async function restringirAccesoNoAutorizado() {
    alert("No cuenta con autorización para acceder a este repositorio. Consulte con el administrador.");
    await signOut(auth);
    window.location.href = "https://github.com";
}

function mostrarDisclaimer() {
    const modal = document.getElementById('disclaimer-modal');
    if (modal) modal.style.display = 'flex';
}

function ocultarDisclaimer() {
    const modal = document.getElementById('disclaimer-modal');
    if (modal) {
        modal.style.opacity = '0';
        modal.style.transition = 'opacity 0.3s ease';
        setTimeout(() => { modal.style.display = 'none'; }, 300);
    }
}

window.aceptarDisclaimer = async function() {
    if (!usuarioActualGlobal) return;
    const emailUser = usuarioActualGlobal.email.toLowerCase().trim();
    localStorage.setItem(STORAGE_KEY_DISCLAIMER, "true");

    try {
        const discRef = doc(db, "aceptaciones_disclaimer", emailUser);
        await setDoc(discRef, {
            email: emailUser,
            aceptado: true,
            repositorio: REPO_ACTUAL,
            fecha_aceptacion: serverTimestamp(),
            dispositivo: navigator.userAgent
        }, { merge: true });

        ocultarDisclaimer();
    } catch (err) {
        console.error("Error al registrar aceptación en Firestore:", err);
        ocultarDisclaimer();
    }
};

function inicializarEstructuraMapaSiEsNecesario() {
    if (map) return; 

    map = L.map('map').setView([-12.055, -77.050], 11);  

    // Capa 1: Google Maps Gris Tenue (Por defecto)
    capaMapaGris = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {  
        maxZoom: 20,  
        subdomains: ['mt0','mt1','mt2','mt3'],  
        attribution: '&copy; Google',  
        opacity: 0.65,  
        className: 'mapa-google-gris'  
    }).addTo(map);

    // Capa 2: Google Maps Satélite Híbrido Tenue (lyrs=y muestra imagen satelital + nombres de calles)
    capaMapaSatelite = L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        maxZoom: 20,
        subdomains: ['mt0','mt1','mt2','mt3'],
        attribution: '&copy; Google Satellite',
        opacity: 0.55,
        className: 'mapa-google-satelite-tenue'
    });

    grupoPoligonos = L.featureGroup().addTo(map);  
    grupoMarcadoresIDs = L.featureGroup().addTo(map);  
    grupoLineasMetro = L.featureGroup().addTo(map);

    cargarDatosYMapaInicial();
}

// Función para alternar entre Mapa Gris y Satélite Tenue
window.cambiarCapaBase = function(modo) {
    if (!map || !capaMapaGris || !capaMapaSatelite) return;

    const btnGris = document.getElementById('btn-mapa-gris');
    const btnSatelite = document.getElementById('btn-mapa-satelite');

    if (modo === 'satelite') {
        if (map.hasLayer(capaMapaGris)) map.removeLayer(capaMapaGris);
        if (!map.hasLayer(capaMapaSatelite)) capaMapaSatelite.addTo(map);
        capaMapaSatelite.bringToBack();

        if (btnGris) btnGris.classList.remove('active');
        if (btnSatelite) btnSatelite.classList.add('active');
    } else {
        if (map.hasLayer(capaMapaSatelite)) map.removeLayer(capaMapaSatelite);
        if (!map.hasLayer(capaMapaGris)) capaMapaGris.addTo(map);
        capaMapaGris.bringToBack();

        if (btnSatelite) btnSatelite.classList.remove('active');
        if (btnGris) btnGris.classList.add('active');
    }
};

function obtenerGrosorLineaMetro() {
    let zoom = map ? map.getZoom() : 11;
    if (zoom <= 11) return 1.5;
    if (zoom <= 13) return 2.5;
    if (zoom <= 15) return 4;
    return 5;
}

function estiloLineaReferencia() {
    return {
        color: "#9ca3af",
        weight: obtenerGrosorLineaMetro(),
        opacity: 0.55,
        interactive: false 
    };
}

function cargarDatosYMapaInicial() {
    Promise.all([  
      fetch('cerramientos.geojson').then(res => res.json()),  
      fetch('lineas.geojson').then(res => res.json()).catch(() => null), 
      new Promise(resolve => {  
        Papa.parse(urlCSV, {  
          download: true,  
          header: true,  
          complete: results => resolve(results.data)  
        });  
      })  
    ]).then(([geojsonData, lineasGeojson, csvData]) => {  
      geojsonDataGlobal = geojsonData;
      datosGlobalesCSV = csvData;

      if (lineasGeojson) {
          L.geoJSON(lineasGeojson, {
              style: estiloLineaReferencia,
              interactive: false
          }).addTo(grupoLineasMetro);
      }

      map.on('zoomend', () => {
          grupoLineasMetro.eachLayer(layer => {
              if (layer.setStyle) {
                  layer.setStyle({ weight: obtenerGrosorLineaMetro() });
              }
          });
      });

      actualizarDashboardYMapa(csvData, geojsonData, 'todos');
    });
}

function normalizarID(texto) {  
 if (!texto) return "";  
 return texto.toString().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();  
}  

function estiloPoligono(feature) {  
 let tipo = feature.properties.tipo ? feature.properties.tipo.toLowerCase() : "";  
 if (tipo === "residual") {
   return { color: "#f472b6", fillColor: "#fce7f3", weight: 3, opacity: 1, fillOpacity: 0.65 };  
 }  
 if (tipo === "liberado") {  
   return { color: "#38bdf8", fillColor: "#e0f2fe", weight: 2, opacity: 0.9, fillOpacity: 0.5 };  
 }  
 if (tipo === "culminada") {  
   return { color: "#315738", fillColor: "#eaf2eb", weight: 2, opacity: 0.9, fillOpacity: 0.5 };  
 }  
 return { color: "#d4a39b", fillColor: "#f5ebe9", weight: 2, opacity: 0.8, fillOpacity: 0.4 };  
}  

function esMenorA30Dias(data) {
    let fechaHoy = new Date("2026-10-01"); 
    let fechaStr = data.Fecha_Liberacion || data.Fecha_Acta || data.Fecha_Constatacion;
    
    if (fechaStr && fechaStr.includes('/')) {
        let partes = fechaStr.split('/');
        if (partes.length === 3) {
            let fechaItem = new Date(`${partes[2]}-${partes[1]}-${partes[0]}`);
            let diferenciaDias = (fechaHoy - fechaItem) / (1000 * 60 * 60 * 24);
            return (diferenciaDias >= 0 && diferenciaDias <= 30);
        }
    }
    return false;
}

function esProximaLiberacion(data) {
    let fechaHoy = new Date("2026-10-01"); 
    let fechaStr = data.Fecha_Liberacion;
    
    if (fechaStr && fechaStr.includes('/')) {
        let partes = fechaStr.split('/');
        if (partes.length === 3) {
            let fechaItem = new Date(`${partes[2]}-${partes[1]}-${partes[0]}`);
            return (fechaItem > fechaHoy);
        }
    }
    return false;
}

function actualizarDashboardYMapa(csvData, geojsonData, filtroEstado) {
 filtroActualGlobal = filtroEstado;
 
 grupoPoligonos.clearLayers();
 grupoMarcadoresIDs.clearLayers();
 mapaDatosSheets = {};
 estructurasUnicasMap.clear();
 marcadoresMapIndex = {};

 csvData.forEach(item => {  
   if (item.ID) {  
     let idNorm = normalizarID(item.ID);  
     mapaDatosSheets[idNorm] = item;  

     if (!estructurasUnicasMap.has(idNorm)) {
       let keys = Object.keys(item);
       let valColD = item[keys[3]] ? item[keys[3]].trim().toLowerCase() : ""; 
       let valTransito = "";
       keys.forEach(k => {
           if (k.toLowerCase().includes("transito") || k.toLowerCase().includes("tránsito")) {
               valTransito = item[k] ? item[k].trim().toLowerCase() : "";
           }
       });
       if (!valTransito && keys.length > 11) {
           valTransito = item[keys[11]] ? item[keys[11]].trim().toLowerCase() : "";
       }

       let esCulminada = (valColD.includes("culminada") || valColD.includes("culminado"));
       let esSi = (valColD === "si");
       let esNo = (valColD === "no");

       let esTransitoSi = (valTransito === "si");
       let esTransitoNo = (valTransito === "no");

       let estadoCalculado = 'inicial';
       if (esCulminada) {
         estadoCalculado = 'culminada';
       } else if (esSi) {
         estadoCalculado = 'liberado_residual'; 
       } else if (esNo) {
         estadoCalculado = 'inicial';
       } else {
         estadoCalculado = 'inicial';
       }

       let cumple30Dias = esMenorA30Dias(item);
       let cumpleProxima = esProximaLiberacion(item);

       let prioridad = 3;
       let tipoFila = 'resto';
       if (cumpleProxima) {
           prioridad = 1;
           tipoFila = 'proxima';
       } else if (cumple30Dias) {
           prioridad = 2;
           tipoFila = 'reciente';
       }

       estructurasUnicasMap.set(idNorm, {
         ...item,
         estadoCalculado: estadoCalculado,
         esSi: esSi,
         esCulminada: esCulminada,
         esNo: esNo,
         esTransitoSi: esTransitoSi,
         esTransitoNo: esTransitoNo,
         cumple30Dias: cumple30Dias,
         cumpleProxima: cumpleProxima,
         prioridad: prioridad,
         tipoFila: tipoFila
       });
     }
   }  
 });  

 let countInicial = 0, countResidual = 0, countLiberado = 0, countCulminada = 0;
 
 estructurasUnicasMap.forEach((data) => {
   if (data.esCulminada) {
     countCulminada++;
   } else if (data.esSi) {
     countLiberado++;
     countResidual++; 
   } else {
     countInicial++; 
   }
 });

 document.getElementById('kpi-inicial').innerText = countInicial;  
 document.getElementById('kpi-residual').innerText = countResidual;  
 document.getElementById('kpi-liberado').innerText = countLiberado;  
 document.getElementById('kpi-culminada').innerText = countCulminada;  

 let featuresOrdenadas = [...geojsonData.features].sort((a, b) => {
   let tA = (a.properties.tipo || "").toLowerCase();
   let tB = (b.properties.tipo || "").toLowerCase();
   if (tA === "residual") return 1;  
   if (tB === "residual") return -1;
   return 0;
 });

 let idsPoligonosFiltrados = new Set();
 let contadorIDsFiltrados = 0;
 let listaElementosTabla = [];

 let geojsonFiltrado = {
   type: "FeatureCollection",
   features: featuresOrdenadas.filter(feature => {
     let tipoGeo = feature.properties.tipo ? feature.properties.tipo.toLowerCase() : "";
     let idGeo = normalizarID(feature.properties.id || feature.properties.ID);
     let datosItem = mapaDatosSheets[idGeo];
     
     if (filtroEstado === 'todos') {
       idsPoligonosFiltrados.add(idGeo);
       return true;
     }

     let coincide = false;
     if (filtroEstado === 'inicial') coincide = (tipoGeo === 'inicial' || !tipoGeo);
     if (filtroEstado === 'residual') coincide = (tipoGeo === 'residual');
     if (filtroEstado === 'liberado') coincide = (tipoGeo === 'liberado');
     if (filtroEstado === 'culminada') coincide = (tipoGeo === 'culminada');
     if (filtroEstado === '30dias') coincide = datosItem && datosItem.cumple30Dias;
     if (filtroEstado === 'proximas') coincide = datosItem && datosItem.cumpleProxima;
     if (filtroEstado === 'transito_si') coincide = datosItem && estructurasUnicasMap.get(idGeo)?.esTransitoSi;
     if (filtroEstado === 'transito_no') coincide = datosItem && estructurasUnicasMap.get(idGeo)?.esTransitoNo;

     if (coincide) {
       idsPoligonosFiltrados.add(idGeo);
     }
     return coincide;
   })
 };

 L.geoJSON(geojsonFiltrado, {  
   style: estiloPoligono,  
   onEachFeature: function(feature, layer) {  
     let idGeo = normalizarID(feature.properties.id || feature.properties.ID);  
     let datos = mapaDatosSheets[idGeo] || { ID: feature.properties.id || 'N/A', Nombre: 'Estructura Línea 2 y 4' };  
     layer.bindPopup(generarHTMLPopup(datos.ID || feature.properties.id, datos));   
   }  
 }).addTo(grupoPoligonos);  

 let boundsArray = [];
 
 estructurasUnicasMap.forEach((item, idNorm) => {  
   let cumpleFiltro = true;
   if (filtroEstado === 'inicial') cumpleFiltro = (item.estadoCalculado === 'inicial');
   if (filtroEstado === 'residual') cumpleFiltro = (item.estadoCalculado === 'liberado_residual' || idsPoligonosFiltrados.has(idNorm));
   if (filtroEstado === 'liberado') cumpleFiltro = (item.estadoCalculado === 'liberado_residual' || idsPoligonosFiltrados.has(idNorm));
   if (filtroEstado === 'culminada') cumpleFiltro = (item.estadoCalculado === 'culminada');
   if (filtroEstado === '30dias') cumpleFiltro = item.cumple30Dias;
   if (filtroEstado === 'proximas') cumpleFiltro = item.cumpleProxima;
   if (filtroEstado === 'transito_si') cumpleFiltro = item.esTransitoSi;
   if (filtroEstado === 'transito_no') cumpleFiltro = item.esTransitoNo;

   if (cumpleFiltro) {
     contadorIDsFiltrados++;
     listaElementosTabla.push(item);

     let lat = parseFloat(item.Latitud ? item.Latitud.toString().replace(',', '.') : "");  
     let lon = parseFloat(item.Longitud ? item.Longitud.toString().replace(',', '.') : "");  

     if (isNaN(lat) || isNaN(lon)) {
       let featMatch = geojsonFiltrado.features.find(f => normalizarID(f.properties.id || f.properties.ID) === idNorm);
       if (featMatch && featMatch.geometry) {
         let coords = featMatch.geometry.coordinates[0][0];
         lon = coords[0];
         lat = coords[1];
       }
     }

     if (!isNaN(lat) && !isNaN(lon)) {  
       boundsArray.push([lat, lon]);

       let marker = L.circleMarker([lat, lon], { radius: 7, fillColor: "#FACC15", color: "#1E293B", weight: 2, opacity: 1, fillOpacity: 1 });  
       marker.bindTooltip(item.ID, { permanent: true, direction: 'right', className: 'id-tooltip', offset: [5, 0] });  
       marker.bindPopup(generarHTMLPopup(item.ID, item));
       
       marker.on('click', () => {
           resaltarFilaEnTabla(idNorm);
       });

       marker.addTo(grupoMarcadoresIDs);  
       marcadoresMapIndex[idNorm] = marker;
     }  
   }  
 });  

 listaElementosTabla.sort((a, b) => a.prioridad - b.prioridad);
 construirTablaHTML(listaElementosTabla);

 actualizarTextoFiltroUI(filtroEstado, contadorIDsFiltrados);

 if (boundsArray.length > 0) {
   map.fitBounds(boundsArray, { padding: [40, 40], maxZoom: 12 });
 } else {
   map.setView([-12.055, -77.050], 11);
 }

 setTimeout(() => { map.invalidateSize(); }, 200);
}

function construirTablaHTML(elementos) {
    let tbody = document.getElementById('tabla-tbody');
    if (!tbody) return;
    tbody.innerHTML = "";

    if (elementos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#64748b; padding: 12px;">No hay registros para mostrar.</td></tr>`;
        return;
    }

    elementos.forEach(item => {
        let idNorm = normalizarID(item.ID);
        let tr = document.createElement('tr');
        tr.className = `fila-${item.tipoTag || item.tipoFila}`;
        tr.setAttribute('data-id', idNorm);

        tr.innerHTML = `
            <td><b>${item.ID || '-'}</b></td>
            <td>${item.Fecha_Constatacion || '-'}</td>
            <td>${item.Fecha_Acta || '-'}</td>
            <td>${item.Fecha_Liberacion || '-'}</td>
            <td>${item.Asiento_Obra || '-'}</td>
            <td>${item.Codigo_Plano || '-'}</td>
        `;

        tr.addEventListener('mouseenter', () => {
            tr.classList.add('fila-hover');
            let marker = marcadoresMapIndex[idNorm];
            if (marker) {
                marker.setStyle({ fillColor: '#EF4444', radius: 10 });
                marker.setZIndexOffset(1000);
            }
        });

        tr.addEventListener('mouseleave', () => {
            tr.classList.remove('fila-hover');
            let marker = marcadoresMapIndex[idNorm];
            if (marker) {
                marker.setStyle({ fillColor: '#FACC15', radius: 7 });
                marker.setZIndexOffset(0);
            }
        });

        tr.addEventListener('click', () => {
            document.querySelectorAll('#tabla-tbody tr').forEach(r => r.classList.remove('fila-seleccionada'));
            tr.classList.add('fila-seleccionada');

            let marker = marcadoresMapIndex[idNorm];
            if (marker && map) {
                map.setView(marker.getLatLng(), 15, { animate: true });
                marker.openPopup();
            }
        });

        tbody.appendChild(tr);
    });
}

function resaltarFilaEnTabla(idNorm) {
    document.querySelectorAll('#tabla-tbody tr').forEach(r => r.classList.remove('fila-seleccionada'));
    let fila = document.querySelector(`#tabla-tbody tr[data-id="${idNorm}"]`);
    if (fila) {
        fila.classList.add('fila-seleccionada');
        fila.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function actualizarTextoFiltroUI(filtro, cantidad) {
 let textoEstado = "TODOS";
 if (filtro === 'inicial') textoEstado = "CERRAMIENTO INICIAL";
 if (filtro === 'residual') textoEstado = "ÁREA RESIDUAL";
 if (filtro === 'liberado') textoEstado = "ÁREA LIBERADA";
 if (filtro === 'culminada') textoEstado = "OBRA CULMINADA";
 if (filtro === '30dias') textoEstado = "< 30 DÍAS";
 if (filtro === 'proximas') textoEstado = "PRÓXIMAS LIBERACIONES";
 if (filtro === 'transito_si') textoEstado = "TRÁNSITO LIBRE (SI)";
 if (filtro === 'transito_no') textoEstado = "TRÁNSITO RESTRINGIDO (NO)";

 let labelMobile = document.getElementById('label-filtro-mobile');
 let labelWeb = document.getElementById('label-filtro-web');
 
 let contenidoStr = `🔍 FILTRAR POR ESTADO: ${textoEstado} (${cantidad})`;
 
 if(labelMobile) labelMobile.innerText = contenidoStr;
 if(labelWeb) labelWeb.innerText = `FILTRAR POR ESTADO: ${textoEstado} (${cantidad})`;
}

function generarHTMLPopup(idEstructura, datos) {
  return `  
    <div style="min-width: 210px; font-size: 11px; background-color: #F5F5EB; padding: 8px; border-radius: 6px;">  
      <h3 style="font-size: 12px; font-weight: 700; color: #0f172a; margin: 0 0 6px 0; border-bottom: 1px solid #d1d5db; padding-bottom: 4px;">${idEstructura}: ${datos.Nombre || 'Estructura Línea 2 y 4'}</h3>  
      <div style="margin-bottom: 3px;">📅 <b>Constatación:</b> ${datos.Fecha_Constatacion || '-'}</div>  
      <div style="margin-bottom: 3px;">📝 <b>Acta:</b> ${datos.Fecha_Acta || '-'}</div>  
      <div style="margin-bottom: 3px;">🚧 <b>Liberación:</b> ${datos.Fecha_Liberacion || '-'}</div>  
      <div style="margin-bottom: 3px;">📖 <b>Asiento:</b> ${datos.Asiento_Obra || '-'}</div>  
      <div>📐 <b>Plano:</b> ${datos.Codigo_Plano || '-'}</div>  
    </div>  
  `;
}

window.filtrarEstado = function(tipo) {
 document.querySelectorAll('.filtro-btn').forEach(btn => btn.classList.remove('active'));
 if (event && event.target) event.target.classList.add('active');
 if (geojsonDataGlobal && datosGlobalesCSV) actualizarDashboardYMapa(datosGlobalesCSV, geojsonDataGlobal, tipo);
}

window.toggleFiltros = function() {  
 const contenido = document.getElementById('filtrosContenido');  
 const icon = document.getElementById('filtro-icon');  
 if (contenido) contenido.classList.toggle('show');  
 if (icon) icon.innerText = contenido.classList.contains('show') ? '▲' : '▼';  
}  

window.toggleLeyenda = function() {
 const contenido = document.getElementById('leyendaContenido');
 const icon = document.getElementById('leyenda-icon');
 if (contenido) contenido.classList.toggle('show');
 if (icon) icon.innerText = contenido.classList.contains('show') ? '▲' : '▼';
}

window.toggleConsultorIA = function() {
 const desplegable = document.getElementById('desplegableIA');
 if (desplegable) desplegable.classList.toggle('show');
}

window.manejarEnterIA = function(event) {
    if (event.key === 'Enter') {
        ejecutarConsultaIA();
    }
}

window.ejecutarConsultaIA = function() {
 let inputElem = document.getElementById('inputConsultaIA');
 if (!inputElem) return;
 let consulta = inputElem.value.trim();
 if(!consulta) return;

 let chatContainer = document.getElementById('iaChatContainer');
 if (!chatContainer) return;
 
 let userBubble = document.createElement('div');
 userBubble.className = 'ia-chat-bubble user';
 userBubble.innerText = consulta;
 chatContainer.appendChild(userBubble);

 let idNorm = normalizarID(consulta);
 let datosID = mapaDatosSheets[idNorm];

 let botBubble = document.createElement('div');
 botBubble.className = 'ia-chat-bubble bot';

 if (datosID) {
   botBubble.innerHTML = `<b>✔ Datos para [${datosID.ID}]:</b><br>` +
                        `• Nombre: ${datosID.Nombre || 'N/A'}<br>` +
                        `• Constatación: ${datosID.Fecha_Constatacion || 'N/A'}<br>` +
                        `• Acta: ${datosID.Fecha_Acta || 'N/A'}<br>` +
                        `• Liberación: ${datosID.Fecha_Liberacion || 'N/A'}<br>` +
                        `• Asiento: ${datosID.Asiento_Obra || 'N/A'}`;
   
   let marker = marcadoresMapIndex[idNorm];
   if (marker && map) {
       map.setView(marker.getLatLng(), 15, { animate: true });
       marker.openPopup();
       resaltarFilaEnTabla(idNorm);
   }
 } else {
   botBubble.innerHTML = `❌ No se encontraron registros para el ID "${consulta}". Verifique e intente nuevamente.`;
 }

 chatContainer.appendChild(botBubble);
 chatContainer.scrollTop = chatContainer.scrollHeight;
 inputElem.value = "";
}

window.copiarReporteTexto = function() {
    let idsCercoInicial = [];
    let idsResidual = [];
    let idsLiberado = [];
    let idsCulminada = [];
    let idsMenores30Días = [];
    let idsProximasLiberaciones = [];

    if (estructurasUnicasMap.size > 0) {
        estructurasUnicasMap.forEach((data, idNorm) => {
            let idOriginal = data.ID || idNorm;
            
            if (data.esCulminada) {
                idsCulminada.push(idOriginal);
            } else if (data.esSi) {
                idsLiberado.push(idOriginal);
                idsResidual.push(idOriginal); 
            } else {
                idsCercoInicial.push(idOriginal);
            }

            if (data.cumple30Dias) {
                let fechaRef = data.Fecha_Liberacion || data.Fecha_Acta || data.Fecha_Constatacion;
                idsMenores30Días.push(`${idOriginal} (${fechaRef})`);
            }

            if (data.cumpleProxima) {
                idsProximasLiberaciones.push(`${idOriginal} (${data.Fecha_Liberacion})`);
            }
        });
    }

    let textoReporte = "=== REPORTE OPERATIVO LÍNEA 2 Y 4 ===\n\n";
    
    textoReporte += `🚧 Cerco Inicial (${idsCercoInicial.length}):\n`;
    textoReporte += `${idsCercoInicial.join(', ')}\n\n`;

    textoReporte += `📐 Área Residual (${idsResidual.length}):\n`;
    textoReporte += `${idsResidual.join(', ')}\n\n`;

    textoReporte += `🔓 Área Liberada (${idsLiberado.length}):\n`;
    textoReporte += `${idsLiberado.join(', ')}\n\n`;

    textoReporte += `✅ Culminadas (${idsCulminada.length}):\n`;
    textoReporte += `${idsCulminada.join(', ')}\n\n`;
    
    textoReporte += `📅 Registros con fecha de liberación, acta o constatación en los últimos 30 días:\n`;
    textoReporte += idsMenores30Días.length > 0 ? `${idsMenores30Días.join(', ')}\n\n` : `Ninguno registrado en el periodo.\n\n`;

    textoReporte += `⏳ Próximas Liberaciones (Fechas Estimadas):\n`;
    textoReporte += idsProximasLiberaciones.length > 0 ? `${idsProximasLiberaciones.join(', ')}\n\n` : `Ninguna próxima liberación programada.\n\n`;
    
    textoReporte += `Fecha del reporte: 01/10/2026\n`;
    textoReporte += `Diseñado por Vladimir Casas.`;

    navigator.clipboard.writeText(textoReporte).then(() => {
        let btn = document.getElementById('btnReporte');
        if (!btn) return;
        let textoOriginal = btn.innerHTML;
        btn.innerHTML = '✅ Copiado';
        btn.classList.add('copiado');
        setTimeout(() => {
            btn.innerHTML = textoOriginal;
            btn.classList.remove('copiado');
        }, 2000);
    }).catch(err => {
        alert("Error al copiar el reporte: " + err);
    });
}
