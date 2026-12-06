varying vec3 vNormal;
varying vec3 vViewDir;
varying float vDepth;

void main() {
  vNormal = normalize(normalMatrix * normal);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewDir = normalize(cameraPosition - mvPosition.xyz);
  vDepth = -mvPosition.z; // Positive depth (0 at camera, increasing away)
  gl_Position = projectionMatrix * mvPosition;
}
