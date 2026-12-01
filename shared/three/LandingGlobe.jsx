import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

const MARKET_COORDS = {
  IN: { lat: 20.6, lon: 79.0 },
  US: { lat: 39.8, lon: -98.6 },
  GB: { lat: 54.0, lon: -2.0 },
  AU: { lat: -25.3, lon: 133.8 },
  AE: { lat: 24.5, lon: 54.4 }
};

function latLonToVector(lat, lon, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -(radius * Math.sin(phi) * Math.cos(theta)),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

export default function LandingGlobe({ country = 'IN', className = '' }) {
  const mountRef = useRef(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || typeof window === 'undefined') return undefined;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = mount.clientWidth || 320;
    const height = mount.clientHeight || 320;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.z = 3.2;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    mount.appendChild(renderer.domElement);

    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 48, 32),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.18, wireframe: true })
    );
    scene.add(sphere);

    const markerGeometry = new THREE.SphereGeometry(0.05, 16, 16);
    const marker = new THREE.Mesh(markerGeometry, new THREE.MeshBasicMaterial({ color: 0xd97706 }));
    scene.add(marker);

    const updateMarker = () => {
      const coords = MARKET_COORDS[String(country || 'IN').toUpperCase()] || MARKET_COORDS.IN;
      const vector = latLonToVector(coords.lat, coords.lon, 1.22);
      marker.position.copy(vector);
    };
    updateMarker();

    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      if (!reducedMotion) sphere.rotation.y += 0.0025;
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      const nextWidth = mount.clientWidth || width;
      const nextHeight = mount.clientHeight || height;
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, [country]);

  return <div ref={mountRef} className={className} style={{ width: '100%', height: '100%', pointerEvents: 'none' }} aria-hidden="true" />;
}
