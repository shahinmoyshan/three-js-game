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

  // Soft rim light from behind for depth
  float facing = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
  float rim = pow(1.0 - facing, uRimPower);
  color += base * rim * uRimStrength;

  gl_FragColor = vec4(color, 1.0);

  // Painterly depth haze via scene fog
  #include <fog_fragment>
}
