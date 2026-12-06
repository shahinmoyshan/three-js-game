import * as THREE from 'three'

/**
 * Toon/shader material for painterly look.
 * Can be used with a depth varying to create banded shading.
 */
export class ToonMaterial extends THREE.ShaderMaterial {
  constructor(options: {
    color?: THREE.ColorRepresentation
    side?: THREE.Side
    transparent?: boolean
  } = {}) {
    // Extract color uniform value, default to gray
    const baseColor = options.color !== undefined ? new THREE.Color(options.color) : new THREE.Color(0x6b8e9f)

    super({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vDepth;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(cameraPosition - mvPosition.xyz);
          vDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uBaseColor;
        uniform float uRimPower;
        uniform float uRimStrength;
        uniform float uToonness;
        uniform float uMaxDepth;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vDepth;
        void main() {
          vec3 base = uBaseColor;
          vec3 lightDir = normalize(vec3(0.45, 0.85, 0.55));
          float diffuse = pow(clamp(dot(normalize(vNormal), lightDir), 0.0, 1.0), uToonness);
          vec3 color = base * diffuse;
          float facing = max(dot(normalize(vNormal), normalize(-vViewDir)), 0.0);
          float rim = pow(1.0 - facing, uRimPower);
          color += base * rim * uRimStrength;
          float viewDepth = -vDepth;
          #ifdef USE_FOG
            float fogFactor = smoothstep(fogNear, fogFar, viewDepth);
            color = mix(color, fogColor, fogFactor);
          #endif
          gl_FragColor = vec4(color, 1.0);
        }
      `,
      uniforms: {
        uBaseColor: { value: baseColor },
        uRimPower: { value: 2.0 },
        uRimStrength: { value: 0.35 },
        uToonness: { value: 0.5 },
        uMaxDepth: { value: 50.0 },
      },
      side: options.side ?? THREE.FrontSide,
      transparent: options.transparent ?? false,
      depthWrite: false,
      fog: true,
    })

    // Store the base color for potential later use
    this.baseColor = baseColor
  }

  /** Base color of the material, used for uniform uploads. */
  baseColor: THREE.Color
}