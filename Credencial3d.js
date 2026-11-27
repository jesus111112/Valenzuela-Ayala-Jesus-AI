import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ------------------------------------------------------------------
   Credencial 3D para el portafolio
   - Flota y se inclina siguiendo el mouse
   - Brillo "holográfico" (iridiscencia + barniz) con una luz que sigue al cursor
   - Al hacer scroll, viaja de lado a lado y se voltea (frente / reverso)
   ------------------------------------------------------------------ */

const MODELO = 'credencial.glb';
const canvas = document.getElementById('credencial-canvas');
const sinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Escena básica ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
camera.position.set(0, 0, 8);

// Reflejos suaves de un "cuarto" de estudio (hacen que el barniz brille)
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// ---------- Luces ----------
scene.add(new THREE.AmbientLight(0xffffff, 0.55));

const luzPrincipal = new THREE.DirectionalLight(0xffffff, 1.1);
luzPrincipal.position.set(2, 3, 5);
scene.add(luzPrincipal);

const luzAzul = new THREE.PointLight(0x4a7ba7, 12, 0, 2); // --light-blue
luzAzul.position.set(-4, -2, 3);
scene.add(luzAzul);

const luzBrillo = new THREE.PointLight(0xd4af37, 10, 0, 2); // --accent-gold, sigue al mouse
luzBrillo.position.set(0, 0, 3);
scene.add(luzBrillo);

// ---------- Polvo dorado de fondo (da profundidad) ----------
const NUM_PARTICULAS = 140;
const posParticulas = new Float32Array(NUM_PARTICULAS * 3);
for (let i = 0; i < NUM_PARTICULAS; i++) {
    posParticulas[i * 3] = (Math.random() - 0.5) * 16;
    posParticulas[i * 3 + 1] = (Math.random() - 0.5) * 9;
    posParticulas[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1;
}
const geoParticulas = new THREE.BufferGeometry();
geoParticulas.setAttribute('position', new THREE.BufferAttribute(posParticulas, 3));
const polvo = new THREE.Points(
    geoParticulas,
    new THREE.PointsMaterial({
        color: 0xd4af37,
        size: 0.035,
        transparent: true,
        opacity: 0.45,
        depthWrite: false
    })
);
scene.add(polvo);

// ---------- Credencial ----------
const tarjeta = new THREE.Group(); // este grupo es el que movemos y rotamos
scene.add(tarjeta);
let tarjetaCargada = false;

new GLTFLoader().load(
    MODELO,
    (gltf) => {
        const modelo = gltf.scene;

        modelo.traverse((obj) => {
            if (!obj.isMesh) return;

            // El modelo no trae normales: las calculamos para que la luz funcione bien
            obj.geometry.computeVertexNormals();

            const textura = obj.material.map;
            textura.anisotropy = renderer.capabilities.getMaxAnisotropy();

            // Material tipo PVC brillante con efecto iridiscente
            obj.material = new THREE.MeshPhysicalMaterial({
                map: textura,
                roughness: 0.4,
                metalness: 0,
                clearcoat: 1,
                clearcoatRoughness: 0.12,
                iridescence: 0.8,
                iridescenceIOR: 1.3,
                iridescenceThicknessRange: [120, 420],
                envMapIntensity: 0.9,
                side: THREE.DoubleSide
            });
        });

        // Normalizamos el tamaño: que mida 1 unidad de ancho (luego se escala en layout())
        const caja = new THREE.Box3().setFromObject(modelo);
        const ancho = caja.max.x - caja.min.x;
        modelo.scale.setScalar(1 / ancho);
        const centro = caja.getCenter(new THREE.Vector3()).multiplyScalar(1 / ancho);
        modelo.position.sub(centro);

        tarjeta.add(modelo);
        tarjetaCargada = true;
        layout();
    },
    undefined,
    (err) => {
        console.error('No se pudo cargar la credencial:', err);
        console.warn('Si abriste el HTML con doble clic, ábrelo con un servidor local ' +
            '(extensión "Live Server" de VS Code o `python -m http.server`).');
    }
);

// ---------- Tamaño y posiciones según la pantalla ----------
let altoVisible = 1, anchoVisible = 1;
let anchoTarjeta = 3.4, desplazamientoX = 2.6;

function layout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    altoVisible = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    anchoVisible = altoVisible * camera.aspect;

    if (w <= 768) {
        // Celular: centrada y detrás del texto
        anchoTarjeta = anchoVisible * 0.8;
        desplazamientoX = 0;
    } else {
        anchoTarjeta = Math.min(3.6, anchoVisible * 0.36);
        desplazamientoX = anchoVisible * 0.26;
    }
    tarjeta.scale.setScalar(anchoTarjeta);
    medirSecciones();
}

// ---------- Scroll: poses de la credencial por sección ----------
const secciones = [...document.querySelectorAll('section.header')];
let centros = [];

function medirSecciones() {
    centros = secciones.map((s) => s.offsetTop + s.offsetHeight / 2);
}

// Pose de la sección i: lado (derecha/izquierda alternando) y giro (frente/reverso alternando)
function pose(i) {
    const derecha = i % 2 === 0;
    return {
        x: derecha ? 1 : -1,
        rotY: i * Math.PI + (derecha ? -0.35 : 0.35)
    };
}

// Devuelve { i, te }: sección actual y avance suavizado hacia la siguiente
function progresoScroll() {
    const y = window.scrollY + window.innerHeight / 2;
    const n = centros.length;
    if (n === 0 || y <= centros[0]) return { i: 0, te: 0 };
    if (y >= centros[n - 1]) return { i: n - 1, te: 0 };
    let i = 0;
    while (i < n - 2 && y >= centros[i + 1]) i++;
    const t = (y - centros[i]) / (centros[i + 1] - centros[i]);
    return { i, te: t * t * (3 - 2 * t) }; // smoothstep
}

// ---------- Mouse ----------
const mouse = { x: 0, y: 0 };          // posición real (-1 a 1)
const mouseSuave = { x: 0, y: 0 };     // posición suavizada
window.addEventListener('pointermove', (e) => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
});

// ---------- Animación ----------
const actual = { x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0 };
const reloj = new THREE.Clock();
let inicioIntro = null;

function animar() {
    requestAnimationFrame(animar);
    const dt = Math.min(reloj.getDelta(), 0.05);
    const t = reloj.elapsedTime;

    // Objetivo según el scroll
    const { i, te } = progresoScroll();
    const a = pose(i);
    const b = pose(Math.min(i + 1, secciones.length - 1));
    const salto = Math.sin(Math.PI * te); // 0 → 1 → 0 durante el viaje entre secciones

    const objetivo = {
        x: THREE.MathUtils.lerp(a.x, b.x, te) * desplazamientoX,
        y: salto * 0.25,
        z: salto * 0.9,
        rotX: 0,
        rotY: THREE.MathUtils.lerp(a.rotY, b.rotY, te),
        rotZ: 0
    };

    // Mouse (inclinación) y flotación
    mouseSuave.x += (mouse.x - mouseSuave.x) * (1 - Math.exp(-dt * 5));
    mouseSuave.y += (mouse.y - mouseSuave.y) * (1 - Math.exp(-dt * 5));

    if (!sinMovimiento) {
        objetivo.rotY += mouseSuave.x * 0.3;
        objetivo.rotX += mouseSuave.y * 0.2;
        objetivo.y += Math.sin(t * 1.2) * 0.08;
        objetivo.rotX += Math.sin(t * 0.8) * 0.04;
        objetivo.rotZ += Math.sin(t * 0.6) * 0.03;
    }

    // Suavizado (inercia)
    const k = sinMovimiento ? 1 : 1 - Math.exp(-dt * 4);
    for (const clave in actual) actual[clave] += (objetivo[clave] - actual[clave]) * k;

    // Animación de entrada: llega girando desde el fondo
    let intro = 0;
    if (tarjetaCargada && !sinMovimiento) {
        if (inicioIntro === null) inicioIntro = t;
        const p = Math.min((t - inicioIntro) / 1.8, 1);
        intro = 1 - (1 - p) ** 3; // easeOutCubic
        intro = 1 - intro;
    }

    tarjeta.position.set(actual.x, actual.y, actual.z - intro * 4);
    tarjeta.rotation.set(actual.rotX, actual.rotY + intro * Math.PI * 1.5, actual.rotZ);

    // La luz dorada persigue el cursor → el brillo se desliza por la credencial
    luzBrillo.position.set(
        mouseSuave.x * anchoVisible * 0.5,
        -mouseSuave.y * altoVisible * 0.5,
        2.5
    );

    // Polvo: deriva lenta + efecto parallax con el scroll
    polvo.rotation.y = t * 0.02;
    polvo.position.y = (window.scrollY % 2000) * 0.0008;

    renderer.render(scene, camera);
}

window.addEventListener('resize', layout);
window.addEventListener('load', medirSecciones);
layout();
animar();
