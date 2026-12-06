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
    const initialColor = options.color !== undefined ? new THREE.Color(options.color) : new THREE.Color(0x6b8e9f)
    const transparent = options.transparent ?? false

    super({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        #include <fog_pars_vertex>
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewDir = -mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        uniform vec3 uBaseColor;
        uniform float uRimPower;
        uniform float uRimStrength;
        uniform float uToonness;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        #include <fog_pars_fragment>
        void main() {
          vec3 base = uBaseColor;
          vec3 lightDir = normalize(vec3(0.45, 0.85, 0.55));
          float diffuse = pow(clamp(dot(normalize(vNormal), lightDir), 0.0, 1.0), uToonness);
          vec3 color = base * diffuse;
          float facing = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
          float rim = pow(1.0 - facing, uRimPower);
          color += base * rim * uRimStrength;
          gl_FragColor = vec4(color, 1.0);
          #include <fog_fragment>
        }
      `,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uBaseColor: { value: initialColor },
          uRimPower: { value: 2.0 },
          uRimStrength: { value: 0.35 },
          uToonness: { value: 0.5 },
        },
      ]),
      side: options.side ?? THREE.FrontSide,
      transparent,
      depthWrite: !transparent,
      fog: true,
    })

    // Point baseColor at the merged uniform instance so mutations affect rendering
    this.baseColor = this.uniforms.uBaseColor.value as THREE.Color
  }

  /** Base color of the material, used for uniform uploads. */
  baseColor: THREE.Color
}