import { camera, cloudPose, makeLut, pointGrid } from './geometry.js';
import { SoftwareView } from './software.js';

const vertHeader = `#version 300 es
precision highp float;
precision highp int;
`;
const fragHeader = vertHeader + 'precision highp sampler2D;\nout vec4 outColor;\n';
const quad =
  vertHeader +
  `
out vec2 uv;
void main() {
  vec2 t=vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv=vec2(t.x,1.-t.y);
  gl_Position=vec4(t*2.-1.,0.,1.);
}`;

const projection = `
uniform vec4 cameraPose;
uniform vec3 lens;
float q(float d){return pow(max(d,0.0),0.64)-.43;}
float zScale(float qd){return 1.0-cameraPose.z*(.78+(.37+lens.z*.74)*qd);}
mat2 rot(float angle){
  float c=cos(angle),s=sin(angle);
  return mat2(c,s,-s,c);
}`;
const surface =
  vertHeader +
  projection +
  `
uniform sampler2D disparity;
uniform int columns;
uniform vec2 grid;
out vec2 uv;
void main(){
  ivec2 cell=ivec2(gl_VertexID%columns,gl_VertexID/columns);
  uv=vec2(cell)/(grid-1.);
  float d=texelFetch(disparity,cell,0).r;
  float nearQ=q(d);
  float z=zScale(nearQ);
  vec2 metric=vec2(lens.x,1.);
  // Off-axis pinhole projection. The reference plane at q=0 stays
  // fixed during a lateral move; nearer and farther rays diverge.
  vec2 xy=(uv-.5+cameraPose.xy*(nearQ*1.16))*metric;
  vec2 p=rot(cameraPose.w)*xy*lens.y/metric;
  gl_Position=vec4(p*vec2(2.,-2.),(.8-d*1.6)*z,z);
}`;
const textureSurface =
  fragHeader +
  projection +
  `
uniform sampler2D imageMap;
uniform sampler2D depthMap;
uniform sampler2D matte;
uniform sampler2D plate;
uniform sampler2D backgroundZ;
uniform vec2 viewSize;
uniform bool foreground;
in vec2 uv;
void main(){
  vec4 surface=vec4(texture(imageMap,uv).rgb,texture(depthMap,uv).r);
  if(foreground){
    float a=texture(matte,uv).r;
    if(a<.014) discard;
    if(a<.995){
      vec2 v=gl_FragCoord.xy/viewSize;
      v.y=1.-v.y;
      vec2 m=vec2(lens.x,1.);
      vec2 p=rot(-cameraPose.w)*((v-.5)*m/lens.y)/m;
      float z=texture(backgroundZ,uv).r;
      vec2 under=p*zScale(q(z))+.5-cameraPose.xy*(q(z)*1.16);
      vec4 below=vec4(texture(plate,under).rgb,z);
      surface=mix(below,surface,a);
    }
  }
  outColor=surface;
}`;
const fillHidden =
  fragHeader +
  projection +
  `
in vec2 uv;
uniform sampler2D hiddenMap;
void main(){
  vec2 metric=vec2(lens.x,1.);
  vec2 p=rot(-cameraPose.w)*((uv-.5)*metric/lens.y)/metric;
  vec2 sampleUV=p+.5;
  for(int i=0;i<2;i++){
    float qd=q(texture(hiddenMap,sampleUV).a);
    sampleUV=p*zScale(qd)+.5-cameraPose.xy*(qd*1.16);
  }
  outColor=texture(hiddenMap,sampleUV);
}`;
const outputLens =
  fragHeader +
  `
in vec2 uv;
uniform sampler2D rendered;
uniform vec2 pixel;
uniform vec2 dof;
void main(){
  vec2 v=vec2(uv.x,1.-uv.y);
  vec4 color=texture(rendered,v);
  float f=abs(color.a-dof.x);
  float r=dof.y*smoothstep(.03,.68,f);
  if(r<.45){outColor=vec4(color.rgb,1.);return;}
  vec3 sum=color.rgb;
  float total=1.;
  // Vogel disk, with an occlusion gate to reduce foreground bleeding.
  vec2 p=vec2(1.,0.);
  mat2 turn=mat2(-.737369,.675490,-.675490,-.737369);
  for(int i=0;i<25;i++){
    vec2 offset=p*sqrt((float(i)+.5)/25.)*r;
    vec4 sampleColor=texture(rendered,v+offset*pixel);
    float w=1.-smoothstep(.045,.18,abs(sampleColor.a-color.a));
    sum+=w*sampleColor.rgb;
    total+=w;
    p=turn*p;
  }
  outColor=vec4(sum/total,1.);
}`;
const depthColor =
  fragHeader +
  `
in vec2 uv;
uniform sampler2D depthMap;
uniform sampler2D imageMap;
uniform sampler2D colorMap;
uniform vec3 settings;
void main(){
  float d=texture(depthMap,uv).r;
  float f=pow(d,settings.x);
  if(settings.z>.5) f=1.-f;
  vec3 rgb=texture(colorMap,vec2((f*255.+.5)/256.,.5)).rgb;
  outColor=vec4(mix(texture(imageMap,uv).rgb,rgb,settings.y),1.);
}`;
const cloudVertex =
  vertHeader +
  `
uniform sampler2D imageMap;
uniform sampler2D depthMap;
uniform sampler2D colorMap;
uniform ivec2 sampleGrid;
uniform vec2 pose;
uniform vec4 values;
uniform int style;
uniform bool masked;
uniform sampler2D cutout;
out vec3 vColor;
void main(){
  ivec2 cell=ivec2(gl_VertexID%sampleGrid.x,gl_VertexID/sampleGrid.x);
  if(masked){
    vec2 center=(vec2(cell)+.5)/vec2(sampleGrid);
    if(texelFetch(cutout,ivec2(center*vec2(textureSize(cutout,0))),0).r<.5){
      gl_Position=vec4(3.,3.,3.,1.);gl_PointSize=1.;vColor=vec3(0.);return;
    }
  }
  // Irregular subpixel sampling avoids regular beats during rotation.
  uint i=uint(gl_VertexID);
  uvec2 rnd=uvec2(i*2u+1u,i*2u+2u);
  rnd=((rnd>>16u)^rnd)*2146121005u;
  rnd=((rnd>>15u)^rnd)*2221713035u;
  rnd^=rnd>>16u;
  vec2 jitter=(vec2(rnd & 65535u)/65535.-.5)*.95;
  vec2 uv=(vec2(cell)+.5+jitter)/vec2(sampleGrid);
  vec2 aspect=vec2(values.x,1.)/max(1.,values.x);
  float d=texture(depthMap,uv).r;
  vec2 stepSize=vec2(2.15)/vec2(textureSize(depthMap,0));
  float neighbours=texture(depthMap,uv+stepSize).r+texture(depthMap,uv-stepSize).r+
    texture(depthMap,uv+vec2(stepSize.x,-stepSize.y)).r+texture(depthMap,uv+vec2(-stepSize.x,stepSize.y)).r;
  d+=clamp((neighbours*.25-d)*.58,-.003,.003);
  float z=1./(.82+pow(d,.64)*values.y*.012);
  vec3 P=vec3((uv-.5)*vec2(1.,-1.)*z*aspect,1.-z);
  vec2 c=cos(pose),s=sin(pose);
  P.xz=mat2(c.x,-s.x,s.x,c.x)*P.xz;
  P.yz=mat2(c.y,-s.y,s.y,c.y)*P.yz;
  float w=max(.32,1.-P.z);
  vec2 screen=P.xy/aspect*values.z*1.62/w;
  gl_Position=vec4(screen,-P.z,1.);
  gl_PointSize=clamp(values.w*(.96+.25*P.z),.82,12.);
  vec3 raw=texture(imageMap,uv).rgb;
  vec3 mapped=texture(colorMap,vec2(pow(d,.64),.5)).rgb;
  if (style==0) vColor=pow(raw,vec3(.83))*1.16+vec3(.035);
  else if(style==1) vColor=mapped*(.66+.56*dot(raw,vec3(.21,.72,.07)))+.06;
  else vColor=vec3(.82,.9,1.)*(.35+.65*dot(raw,vec3(.21,.72,.07)));
}`;
const cloudFragment =
  fragHeader +
  `
in vec3 vColor;
void main(){
  float r=length(gl_PointCoord-.5);
  if(r>.5) discard;
  outColor=vec4(vColor*(1.13-.46*r),1.);
}`;

function program(gl, vert, frag) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      throw Error(error);
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const info = { id: program };
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(program, i);
    info[name] = gl.getUniformLocation(program, name);
  }
  return info;
}

export function createRenderer(canvas, preferCPU = false) {
  const gl =
    !preferCPU &&
    canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
      stencil: false,
    });
  if (!gl) return new SoftwareView(canvas);
  return new SpatialView(canvas, gl);
}

class SpatialView {
  constructor(canvas, gl) {
    this.name = 'WebGL 2.0';
    this.canvas = canvas;
    this.gl = gl;
    this.programs = {
      fill: program(gl, quad, fillHidden),
      mesh: program(gl, surface, textureSurface),
      post: program(gl, quad, outputLens),
      depth: program(gl, quad, depthColor),
      cloud: program(gl, cloudVertex, cloudFragment),
    };
    this.textures = [];
    this.paletteName = null;
    this.buffer = gl.createBuffer();
    this.framebuffer = gl.createFramebuffer();
    this.zbuffer = gl.createRenderbuffer();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.disable(gl.DITHER);
  }
  texture(unit, data, width = 0, height = 0, gray = false) {
    const gl = this.gl;
    const tex = (this.textures[unit] ??= gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (data instanceof Float32Array)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, width, height, 0, gl.RED, gl.FLOAT, data);
    else if (width)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gray ? gl.R8 : gl.RGBA8,
        width,
        height,
        0,
        gray ? gl.RED : gl.RGBA,
        gl.UNSIGNED_BYTE,
        data,
      );
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return tex;
  }
  load(scene) {
    this.scene = scene;
    const { image, depthMap, mesh } = scene;
    const gl = this.gl;
    this.texture(0, image);
    this.texture(1, depthMap);
    this.texture(2, mesh.geometry, mesh.w, mesh.h, true);
    this.texture(3, mesh.back, mesh.w, mesh.h);
    this.texture(10, mesh.continuous, mesh.w, mesh.h);
    if (scene.layers) {
      this.texture(6, scene.layers[0]);
      this.texture(7, scene.layers[2]);
      this.texture(8, mesh.subject, mesh.w, mesh.h, true);
      this.texture(9, mesh.plate.mask, mesh.w, mesh.h, true);
      this.texture(11, mesh.plate.continuous, mesh.w, mesh.h);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    this.resize(this.canvas.width, this.canvas.height);
  }
  resize(w, h) {
    const gl = this.gl;
    if (this.width === w && this.height === h) return;
    this.width = this.canvas.width = w;
    this.height = this.canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.texture(4, null, w, h),
      0,
    );
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.zbuffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.zbuffer);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error('图像缓冲区创建失败');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  palette(name) {
    if (name !== this.paletteName) {
      this.texture(5, makeLut(name), 256, 1);
      this.paletteName = name;
    }
  }
  render(mode, s, phase = 0, manual = [0, 0]) {
    const { gl, programs, scene } = this;
    if (!scene || gl.isContextLost()) return;
    const ratio = scene.width / scene.height;
    if (mode === 'depth') {
      gl.disable(gl.DEPTH_TEST);
      const p = programs.depth;
      this.palette(s.palette);
      gl.useProgram(p.id);
      gl.uniform1i(p.imageMap, 0);
      gl.uniform1i(p.depthMap, 1);
      gl.uniform1i(p.colorMap, 5);
      gl.uniform3f(p.settings, s.gamma / 100, s.mix / 100, s.invert ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }
    if (mode === 'cloud') {
      const p = programs.cloud;
      this.palette('ice');
      gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0.027, 0.032, 0.042, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(p.id);
      gl.uniform1i(p.imageMap, 0);
      gl.uniform1i(p.depthMap, 1);
      gl.uniform1i(p.colorMap, 5);
      const layered = scene.layers && s.complete;
      gl.uniform1i(p.cutout, layered ? 9 : 0);
      gl.uniform1i(p.masked, 0);
      if (layered) gl.uniform1i(p.imageMap, 6);
      gl.uniform1i(p.depthMap, layered ? 11 : 10);
      const [nx, ny] = pointGrid(s, ratio);
      gl.uniform2i(p.sampleGrid, nx, ny);
      gl.uniform2f(p.pose, ...cloudPose(s, phase));
      const px = Math.max(this.width, this.height) / Math.max(nx, ny);
      gl.uniform4f(p.values, ratio, s.depth, s.zoom / 100, (0.24 + 0.0106 * s.diameter) * px);
      gl.uniform1i(p.style, ['rgb', 'ice', 'white'].indexOf(s.color));
      gl.drawArrays(gl.POINTS, 0, nx * ny);
      if (layered) {
        gl.uniform1i(p.imageMap, 0);
        gl.uniform1i(p.depthMap, 8);
        gl.uniform1i(p.masked, 1);
        gl.drawArrays(gl.POINTS, 0, nx * ny);
      }
      return;
    }
    const { mesh } = scene;
    const pose = camera(s, phase, manual, ratio);
    const setCamera = (p) => {
      gl.useProgram(p.id);
      gl.uniform4f(p.cameraPose, pose.x, pose.y, pose.zoom, pose.roll);
      gl.uniform3f(p.lens, ratio, pose.crop, pose.depth);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.disable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const bg = programs.fill;
    setCamera(bg);
    gl.uniform1i(bg.hiddenMap, 3);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const front = programs.mesh;
    gl.enable(gl.DEPTH_TEST);
    setCamera(front);
    gl.uniform1i(front.foreground, 0);
    gl.uniform1i(front.matte, scene.layers ? 7 : 0);
    gl.uniform1i(front.plate, scene.layers ? 6 : 0);
    gl.uniform1i(front.backgroundZ, 2);
    gl.uniform2f(front.viewSize, this.width, this.height);
    gl.uniform1i(front.imageMap, scene.layers ? 6 : 0);
    gl.uniform1i(front.depthMap, scene.layers ? 2 : 1);
    gl.uniform1i(front.disparity, 2);
    gl.uniform1i(front.columns, mesh.w);
    gl.uniform2f(front.grid, mesh.w, mesh.h);
    gl.drawElements(gl.TRIANGLES, mesh.baseCount, gl.UNSIGNED_INT, 0);
    if (scene.layers) {
      gl.uniform1i(front.foreground, 1);
      gl.uniform1i(front.imageMap, 0);
      gl.uniform1i(front.depthMap, 8);
      gl.uniform1i(front.disparity, 8);
      gl.drawElements(
        gl.TRIANGLES,
        mesh.indices.length - mesh.baseCount,
        gl.UNSIGNED_INT,
        mesh.baseCount * 4,
      );
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    const post = programs.post;
    gl.useProgram(post.id);
    gl.uniform1i(post.rendered, 4);
    gl.uniform2f(post.pixel, 1 / this.width, 1 / this.height);
    gl.uniform2f(
      post.dof,
      s.focus / 100,
      s.dof ? Math.max(this.width, this.height) * s.blur * 0.000155 : 0,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  sample(x, y) {
    const gl = this.gl,
      p = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.readPixels(
      Math.min(this.width - 1, Math.floor(x * this.width)),
      Math.min(this.height - 1, Math.floor((1 - y) * this.height)),
      1,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      p,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return p[3] / 255;
  }
  destroy() {
    const gl = this.gl;
    for (const p of Object.values(this.programs)) gl.deleteProgram(p.id);
    for (const tex of this.textures) if (tex) gl.deleteTexture(tex);
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteRenderbuffer(this.zbuffer);
    gl.deleteBuffer(this.buffer);
    this.scene = null;
  }
}
