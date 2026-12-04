(() => {
  'use strict';

  if (!window.THREE) {
    throw new Error('Three.js 未能加载，请检查 vendor/three/three.min.js。');
  }

  THREE.ColorManagement.legacyMode = false;

  // ===========================================================================
  // 基础环境
  // ===========================================================================

  const canvas = document.getElementById('scene');
  const labelLayer = document.getElementById('label-layer');
  const leaderLayer = document.getElementById('leader-layer');
  const hud = document.getElementById('hud');

  const scene = new THREE.Scene();
  // 暗黑科技数字孪生：背景与雾统一成深蓝黑，远处设备直接隐入黑暗。
  scene.background = new THREE.Color(0x070c16);
  // 总平面东侧煤场到西侧 GIS 的跨度约 840，雾的起止距离整体外推，
  // 否则远端 GIS 厂房与铁塔会被雾直接吃掉。
  // 南侧再接上「变电站 + 工业厂房 + 城市街区」之后，全链路纵深拉到 ~760，
  // 全景沙盘机位要退到 1300 以外，雾的远端一并外推，否则工厂与城市会糊进背景。
  // 远端 3600 仍小于地面平面（6000）四角到机位的距离，俯视时看不到地面边缘。
  scene.fog = new THREE.Fog(0x070c16, 1500, 3600);

  // 默认取景：站在厂区东北侧的高空斜俯视，让整条「煤场 → 主厂房 → GIS」
  // 东西轴线横贯画面，同时把南北向的 汽机房 → 锅炉房 → 烟气岛 → 烟囱 一路排开。
  // 烟囱换成 240 高的双管集束烟囱之后重新反算过包络（含烟囱顶、铁塔列、煤场东缘），
  // 保证 16:9 与 16:10 两种窗口下三列都完整入画、且不被底部 HUD 压住。
  // 默认取景：拉近并压低，让主厂房、煤场、GIS、烟囱一起充满画面核心区。
  // 用「投影包围盒」搜索过：方位 22°、俯角 10°、距离 695（原来 38°/24°/924）。
  // 约束是这四组设备全部落在安全框内（左右 12 px、底边避开 HUD）。
  const CAMERA_START = new THREE.Vector3(275, 165, 640);
  const CAMERA_TARGET = new THREE.Vector3(20, 45, 10);
  const camera = new THREE.PerspectiveCamera(
    40,
    window.innerWidth / window.innerHeight,
    0.5,
    3000
  );
  camera.position.copy(CAMERA_START);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // 暗场：曝光压到 1.0，亮度交给自发光管线与泛光去给。
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.copy(CAMERA_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.6;
  controls.minDistance = 150;
  controls.maxDistance = 1750;
  controls.minPolarAngle = 0.14;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.screenSpacePanning = true;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
  controls.update();

  // 光照：暗场里只留一盏冷色主光 + 极低的环境补光，靠自发光与泛光出效果。
  // 明亮实景主题下同一批灯会被 applyTheme() 重新标定（见「双主题核心」一节）。
  const ambient = new THREE.AmbientLight(0x9fc4ff, 0.09);
  scene.add(ambient);

  const skyFill = new THREE.HemisphereLight(0x2a4d7a, 0x05080f, 0.3);
  scene.add(skyFill);

  const sun = new THREE.DirectionalLight(0x9fc4ff, 0.62);
  sun.position.set(-285, 460, 335);
  sun.target.position.set(-20, 45, -35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // 三列式厂区东西向拉长到 ~840，阴影视锥要跟着放大，否则煤场与 GIS 处没有影子。
  sun.shadow.camera.left = -820;
  sun.shadow.camera.right = 820;
  sun.shadow.camera.top = 820;
  sun.shadow.camera.bottom = -760;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 2000;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.45;
  scene.add(sun);
  scene.add(sun.target);

  const coolFill = new THREE.DirectionalLight(0x4fb8ff, 0.12);
  coolFill.position.set(300, 180, -360);
  scene.add(coolFill);

  // 科技感轮廓光：从机位背后打一盏冷青补光，让玻璃外壳的边缘亮起来。
  const rimLight = new THREE.DirectionalLight(0x35d6ff, 0.35);
  rimLight.position.set(420, 220, 620);
  scene.add(rimLight);

  // ===========================================================================
  // HDR 环境光（IBL）
  // ===========================================================================
  //
  // 硬约束：CSP 是 connect-src 'none'，而且必须能直接双击 index.html（file://）打开。
  // 所以不能用 fetch / XHR / RGBELoader.load() 去取 .hdr —— 那会同时踩到 CSP 与
  // file:// 的两道限制。
  //
  // 采用的做法：把一整张 .hdr 文件（含 Radiance 头和 RGBE 像素）base64 内联进
  // assets/hdr/env-plant-sky.js，随页面用经典 <script> 加载；运行时解码成
  // ArrayBuffer 交给 RGBELoader.parse()，再用 PMREMGenerator 预滤波成 IBL 贴图。
  // 全程零网络请求，CSP 一个字都不用改，离线可用。
  //
  // 要换成真实 CC0 全景 HDR：把整文件 base64 后替换 PLANT_HDR_ENV.base64 即可，
  // 宽度/高度会从 .hdr 自带头里读出来。
  const environment = {
    ready: false,
    source: 'assets/hdr/env-plant-sky.js',
    resolution: null,
    hdrExposure: null,
    reason: null
  };

  function decodeBase64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function createEnvironmentMap() {
    const payload = window.PLANT_HDR_ENV;
    if (!payload || typeof payload.base64 !== 'string') {
      throw new Error('未找到 PLANT_HDR_ENV（assets/hdr/env-plant-sky.js）。');
    }
    if (!THREE.RGBELoader) {
      throw new Error('未找到 THREE.RGBELoader（vendor/three/RGBELoader.js）。');
    }

    const hdr = new THREE.RGBELoader().parse(decodeBase64ToArrayBuffer(payload.base64));
    if (!hdr || !hdr.width || !hdr.height) {
      throw new Error('HDR 字节解析失败。');
    }

    const source = new THREE.DataTexture(
      hdr.data,
      hdr.width,
      hdr.height,
      THREE.RGBAFormat,
      hdr.type
    );
    source.mapping = THREE.EquirectangularReflectionMapping;
    source.encoding = THREE.LinearEncoding;
    source.minFilter = THREE.LinearFilter;
    source.magFilter = THREE.LinearFilter;
    source.generateMipmaps = false;
    // .hdr 的第 0 行是天顶，等距圆柱贴图的 v=1 也是天顶，PMREM 采样依赖这个朝向。
    source.flipY = true;
    source.needsUpdate = true;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const target = pmrem.fromEquirectangular(source);
    scene.environment = target.texture;

    source.dispose();
    pmrem.dispose();

    environment.ready = true;
    environment.resolution = hdr.width + 'x' + hdr.height;
    environment.hdrExposure = hdr.exposure;
    return target;
  }

  // 环境贴图失败时不能让整个场景崩掉：退回纯灯光照明，其余功能照常。
  try {
    createEnvironmentMap();
  } catch (error) {
    environment.reason = error && error.message ? error.message : String(error);
    console.warn('HDR 环境贴图不可用，已退回无 IBL 照明：', error);
  }

  // ===========================================================================
  // 布局与尺寸
  // ===========================================================================

  // 北仑电厂式「三列式」总平面：
  //   X 轴 = 东西向（+X 为东）：自东向西 条形煤场 → 主厂房区 → 500kV GIS → 输电铁塔。
  //   Z 轴 = 南北向（+Z 为北）：主厂房区内自北向南 汽机房 → 锅炉房 → 烟气处理岛 → 烟囱。
  // 三列之间留出道路与管廊宽度（约 40–50），任何两个体的占地都不允许相交。
  const LAYOUT = {
    // 东列：条形煤场（三跨长条煤棚，长轴南北向）
    coalYard: new THREE.Vector3(294, 0, 40),
    // 西列：500kV GIS 屋内配电装置（大型封闭式厂房）
    gis: new THREE.Vector3(-330, 0, 20),
    // 中列北段：汽机房（汽轮发电机组）
    turbine: new THREE.Vector3(20, 0, 70),
    // 中列中段：锅炉房
    boiler: new THREE.Vector3(-130, 0, -20),
    // 凝汽器紧贴汽机房南侧（汽机房—凝汽器—循环水的常规关系）
    condenser: new THREE.Vector3(65, 0, 110),
    // 海水直流冷却的循环水泵房：主厂房西北侧、贴着冷却水管起点布置
    // （原来孤零零放在 z=208 的空地上，全景机位下会看成一个悬空的发光线框，已收回厂区）
    pumpHouse: new THREE.Vector3(-120, 0, 155),
    // 中列南段：烟气处理岛，沿东西向一字排开（东端收进中列，不侵占煤场那一列）
    scr: new THREE.Vector3(-95, 0, -110),
    aph: new THREE.Vector3(-35, 0, -120),
    esp: new THREE.Vector3(25, 0, -130),
    fgd: new THREE.Vector3(85, 0, -140),
    // 全厂最南端：双管集束烟囱（总高 240）
    stack: new THREE.Vector3(130, 0, -178),
    // 输电铁塔列：整体移到 GIS 厂房外侧（西侧）的一段
    gridX: -470,
    gridZs: [-300, -160, -20, 120]
  };

  const BOILER_HEIGHT = 130;
  const STACK_HEIGHT = 240;

  const plantRoot = new THREE.Group();
  scene.add(plantRoot);

  // ===========================================================================
  // 材质
  // ===========================================================================

  // ---------------------------------------------------------------------------
  // 材质工厂
  // ---------------------------------------------------------------------------
  // Step 1 起，主要设备表面从 MeshStandardMaterial 升级到 MeshPhysicalMaterial，
  // 但按「组」控制开销，不追求全场最高参数：
  //   paintedMetal    涂装钢构（锅炉外壳、汽缸、烟气箱体、管道）：金属度中等 +
  //                   一层清漆，负责近景的涂层高光。
  //   bareMetal       裸金属 / 机加工面（转子、叶轮、水冷壁、受热面管束）：
  //                   金属度高、粗糙度低，靠 HDR 环境反射出真实质感。
  //   coatedConcrete  混凝土 / 防腐保温层（冷却塔壳体、烟囱、平台）：低金属度、
  //                   高粗糙度，只用很轻的 sheen 提一点边缘光。
  //   matteSurface    地面、内件、填料等大面积哑光面，保持 Standard 以省开销。
  // envMapIntensity 按组标定：直接受光的涂装面 0.85–1.25，混凝土 0.4–0.65，
  // 地面/内件 0.2–0.35，避免 IBL 把浅灰场景整体推亮。
  function paintedMetal(params) {
    return new THREE.MeshPhysicalMaterial(Object.assign({
      roughness: 0.56,
      metalness: 0.3,
      clearcoat: 0.34,
      clearcoatRoughness: 0.4,
      envMapIntensity: 1
    }, params));
  }

  function bareMetal(params) {
    return new THREE.MeshPhysicalMaterial(Object.assign({
      roughness: 0.38,
      metalness: 0.66,
      clearcoat: 0.24,
      clearcoatRoughness: 0.28,
      envMapIntensity: 1.15
    }, params));
  }

  function coatedConcrete(params) {
    return new THREE.MeshPhysicalMaterial(Object.assign({
      roughness: 0.9,
      metalness: 0.05,
      sheen: 0.25,
      sheenRoughness: 0.85,
      sheenColor: new THREE.Color(0xffffff),
      envMapIntensity: 0.55
    }, params));
  }

  function matteSurface(params) {
    return new THREE.MeshStandardMaterial(Object.assign({
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.3
    }, params));
  }

  const M = {
    ground: matteSurface({
      color: 0xbcc4c0,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.22
    }),
    sitePad: matteSurface({
      color: 0xb1b9b4,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.24
    }),
    boilerBase: paintedMetal({
      color: 0x8d8578,
      roughness: 0.74,
      metalness: 0.18,
      clearcoat: 0.18,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.7
    }),
    boilerShell: paintedMetal({
      color: 0xbdb4a2,
      roughness: 0.62,
      metalness: 0.26,
      clearcoat: 0.4,
      clearcoatRoughness: 0.38,
      envMapIntensity: 1,
      side: THREE.DoubleSide
    }),
    boilerTrim: paintedMetal({
      color: 0x8d8578,
      roughness: 0.55,
      metalness: 0.34,
      clearcoat: 0.32,
      clearcoatRoughness: 0.42,
      envMapIntensity: 1.05,
      side: THREE.DoubleSide
    }),
    boilerInterior: paintedMetal({
      color: 0x4b5450,
      roughness: 0.86,
      metalness: 0.14,
      clearcoat: 0.1,
      clearcoatRoughness: 0.6,
      envMapIntensity: 0.62,
      side: THREE.DoubleSide
    }),
    furnaceWall: paintedMetal({
      color: 0x3a4440,
      roughness: 0.94,
      metalness: 0.06,
      clearcoat: 0.05,
      clearcoatRoughness: 0.7,
      envMapIntensity: 0.3,
      side: THREE.DoubleSide
    }),
    flame: new THREE.MeshBasicMaterial({
      color: 0xff7a2f,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }),
    ember: new THREE.MeshBasicMaterial({
      color: 0xffb44f,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }),
    waterWall: bareMetal({
      color: 0x8ba4b2,
      roughness: 0.44,
      metalness: 0.52,
      clearcoat: 0.25,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.1,
      emissive: 0x17262f,
      emissiveIntensity: 0.2
    }),
    superheater: bareMetal({
      color: 0xd28e5c,
      roughness: 0.42,
      metalness: 0.46,
      clearcoat: 0.22,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.05,
      emissive: 0x2d1508,
      emissiveIntensity: 0.16
    }),
    reheater: bareMetal({
      color: 0xbe6b65,
      roughness: 0.44,
      metalness: 0.44,
      clearcoat: 0.22,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.05,
      emissive: 0x2a0c0b,
      emissiveIntensity: 0.15
    }),
    economizer: bareMetal({
      color: 0x7da098,
      roughness: 0.46,
      metalness: 0.42,
      clearcoat: 0.2,
      clearcoatRoughness: 0.32,
      envMapIntensity: 1.05,
      emissive: 0x102521,
      emissiveIntensity: 0.16
    }),
    // 五缸四排汽：超高压缸（最前、最细）与两个低压缸的配色各自差异化，便于区分 5 个缸体。
    turbineUHP: paintedMetal({
      color: 0x8c4a35,
      roughness: 0.5,
      metalness: 0.34,
      clearcoat: 0.6,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineUHPTrim: paintedMetal({
      color: 0x62332a,
      roughness: 0.56,
      metalness: 0.38,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.12,
      side: THREE.DoubleSide
    }),
    turbineHP: paintedMetal({
      color: 0xae5b44,
      roughness: 0.48,
      metalness: 0.32,
      clearcoat: 0.62,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineHPTrim: paintedMetal({
      color: 0x7f3f30,
      roughness: 0.54,
      metalness: 0.38,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineIP: paintedMetal({
      color: 0xc59a42,
      roughness: 0.5,
      metalness: 0.3,
      clearcoat: 0.62,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineIPTrim: paintedMetal({
      color: 0x92702d,
      roughness: 0.56,
      metalness: 0.34,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineLP: paintedMetal({
      color: 0x5b7f96,
      roughness: 0.5,
      metalness: 0.32,
      clearcoat: 0.6,
      clearcoatRoughness: 0.26,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineLPTrim: paintedMetal({
      color: 0x47616f,
      roughness: 0.56,
      metalness: 0.38,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineLPB: paintedMetal({
      color: 0x8fb4c2,
      roughness: 0.5,
      metalness: 0.32,
      clearcoat: 0.6,
      clearcoatRoughness: 0.26,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbineLPBTrim: paintedMetal({
      color: 0x587a8a,
      roughness: 0.56,
      metalness: 0.38,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide
    }),
    turbinePlatform: coatedConcrete({
      color: 0x817b70,
      roughness: 0.92,
      metalness: 0.03,
      sheen: 0.14,
      envMapIntensity: 0.4
    }),
    turbineDeck: coatedConcrete({
      color: 0xaaa69c,
      roughness: 0.9,
      metalness: 0.04,
      sheen: 0.14,
      envMapIntensity: 0.45
    }),
    generator: paintedMetal({
      color: 0xa7aa9e,
      roughness: 0.44,
      metalness: 0.44,
      clearcoat: 0.68,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.25
    }),
    generatorTrim: paintedMetal({
      color: 0x6f726a,
      roughness: 0.5,
      metalness: 0.5,
      clearcoat: 0.45,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.2
    }),
    rotor: bareMetal({
      color: 0xaeb9bd,
      roughness: 0.3,
      metalness: 0.62,
      clearcoat: 0.3,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.3,
      emissive: 0x29343a,
      emissiveIntensity: 0.18
    }),
    rotorDisk: bareMetal({
      color: 0xc5cdcf,
      roughness: 0.28,
      metalness: 0.66,
      clearcoat: 0.28,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.35,
      emissive: 0x2c373c,
      emissiveIntensity: 0.18
    }),
    steel: bareMetal({
      color: 0x3d4d57,
      roughness: 0.52,
      metalness: 0.58,
      clearcoat: 0.15,
      clearcoatRoughness: 0.35,
      envMapIntensity: 0.95
    }),
    insulator: paintedMetal({
      color: 0xe4e8ea,
      roughness: 0.3,
      metalness: 0.1,
      clearcoat: 0.55,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1.1
    }),
    conductor: new THREE.MeshBasicMaterial({
      color: 0x3b4850,
      fog: true
    }),
    coolingShell: coatedConcrete({
      color: 0xc9c3b6,
      roughness: 0.88,
      metalness: 0.03,
      sheen: 0.3,
      sheenRoughness: 0.8,
      envMapIntensity: 0.5,
      side: THREE.DoubleSide
    }),
    coolingTrim: paintedMetal({
      color: 0x888175,
      roughness: 0.7,
      metalness: 0.16,
      clearcoat: 0.2,
      clearcoatRoughness: 0.5,
      envMapIntensity: 0.75,
      side: THREE.DoubleSide
    }),
    coolingInner: matteSurface({
      color: 0x555d59,
      roughness: 0.96,
      metalness: 0.04,
      envMapIntensity: 0.3
    }),
    fill: matteSurface({
      color: 0x4d6b68,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.25,
      side: THREE.DoubleSide
    }),
    fillEdge: matteSurface({
      color: 0x78938e,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.7
    }),
    // 水面保持 Standard：低粗糙度 + IBL 已经能得到合格反射，
    // 不需要 transmission / 折射，避免额外的渲染开销。
    basinWater: new THREE.MeshStandardMaterial({
      color: 0x269ca4,
      roughness: 0.16,
      metalness: 0.2,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.0,
      side: THREE.DoubleSide
    }),
    condenser: paintedMetal({
      color: 0x6f8994,
      roughness: 0.5,
      metalness: 0.34,
      clearcoat: 0.4,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.1
    }),
    condenserTrim: paintedMetal({
      color: 0x475d68,
      roughness: 0.54,
      metalness: 0.4,
      clearcoat: 0.3,
      clearcoatRoughness: 0.34,
      envMapIntensity: 1.05
    }),
    flueBox: paintedMetal({
      color: 0x9da6a3,
      roughness: 0.72,
      metalness: 0.2,
      clearcoat: 0.22,
      clearcoatRoughness: 0.5,
      envMapIntensity: 0.85
    }),
    flueBoxDark: paintedMetal({
      color: 0x67747a,
      roughness: 0.7,
      metalness: 0.26,
      clearcoat: 0.2,
      clearcoatRoughness: 0.52,
      envMapIntensity: 0.9
    }),
    flueInner: matteSurface({
      color: 0x3a4346,
      roughness: 0.9,
      metalness: 0.08,
      envMapIntensity: 0.5
    }),
    chimney: coatedConcrete({
      color: 0xbfbeb5,
      roughness: 0.78,
      metalness: 0.08,
      sheen: 0.22,
      sheenRoughness: 0.8,
      envMapIntensity: 0.62
    }),
    chimneyBand: paintedMetal({
      color: 0x777f7e,
      roughness: 0.74,
      metalness: 0.2,
      clearcoat: 0.15,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.8
    }),
    pipeWater: bareMetal({
      color: 0x2369e6,
      roughness: 0.3,
      metalness: 0.4,
      clearcoat: 0.4,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.15,
      emissive: 0x0b2c77,
      emissiveIntensity: 0.18
    }),
    pipeWaterLight: bareMetal({
      color: 0x4e8cf4,
      roughness: 0.3,
      metalness: 0.4,
      clearcoat: 0.4,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.15,
      emissive: 0x12337a,
      emissiveIntensity: 0.16
    }),
    pipeCooling: bareMetal({
      color: 0x0aa99b,
      roughness: 0.3,
      metalness: 0.4,
      clearcoat: 0.4,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.15,
      emissive: 0x064744,
      emissiveIntensity: 0.18
    }),
    pipeFlue: paintedMetal({
      color: 0x6f797f,
      roughness: 0.6,
      metalness: 0.28,
      clearcoat: 0.18,
      clearcoatRoughness: 0.46,
      envMapIntensity: 0.95
    }),
    pumpWater: paintedMetal({
      color: 0x2b6bc8,
      roughness: 0.46,
      metalness: 0.3,
      clearcoat: 0.4,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.05
    }),
    pumpCooling: paintedMetal({
      color: 0x0b8e86,
      roughness: 0.46,
      metalness: 0.3,
      clearcoat: 0.4,
      clearcoatRoughness: 0.3,
      envMapIntensity: 1.05
    }),
    energy: new THREE.MeshBasicMaterial({
      color: 0xf4ae32,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      depthWrite: false
    }),
    energyGlow: new THREE.MeshBasicMaterial({
      color: 0xf6c85d,
      transparent: true,
      opacity: 0.16,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    }),
    // 条形煤场：压型钢板拱顶（内面也要可见，拱棚两端是敞开的）+ 挡煤墙 / 拱肋。
    coalShed: paintedMetal({
      color: 0x71808b,
      roughness: 0.58,
      metalness: 0.24,
      clearcoat: 0.3,
      clearcoatRoughness: 0.38,
      envMapIntensity: 1.05,
      side: THREE.DoubleSide
    }),
    coalShedTrim: paintedMetal({
      color: 0x98a2a7,
      roughness: 0.62,
      metalness: 0.26,
      clearcoat: 0.2,
      clearcoatRoughness: 0.46,
      envMapIntensity: 0.95
    }),
    coalPile: matteSurface({
      color: 0x24282a,
      roughness: 0.99,
      metalness: 0.02,
      envMapIntensity: 0.14
    }),
    // 500kV GIS：浅色复合板封闭厂房，比烟气箱体更亮一档以便与主厂房区分。
    gisHall: paintedMetal({
      color: 0xa9b2b0,
      roughness: 0.66,
      metalness: 0.2,
      clearcoat: 0.18,
      clearcoatRoughness: 0.5,
      envMapIntensity: 0.72
    }),
    gisTrim: paintedMetal({
      color: 0x5d6866,
      roughness: 0.7,
      metalness: 0.3,
      clearcoat: 0.12,
      clearcoatRoughness: 0.56,
      envMapIntensity: 0.75
    }),
    // 循环水泵房：海水直冷机组配套的小体量厂房，比 GIS 略暖一点，避免两栋楼撞色。
    pumpHouse: paintedMetal({
      color: 0xb4b6ac,
      roughness: 0.66,
      metalness: 0.2,
      clearcoat: 0.2,
      clearcoatRoughness: 0.48,
      envMapIntensity: 0.8
    })
  };

  // ---------------------------------------------------------------------------
  // 工业表面加强
  // ---------------------------------------------------------------------------
  // Step 1 之后画面仍偏「塑料感」：金属度不够、粗糙度偏高，HDR 环境贴图在表面上
  // 只形成一片均匀的奶白反光，看不出金属与环境的关系。
  //
  // 这里按组统一做一次定标：金属件抬高 metalness、压低 roughness，让环境反射出现
  // 明确的明暗过渡和高光带；混凝土件反过来加粗糙度、砍掉 sheen 的塑料味。
  // 集中在一处调整，避免 40 个材质块里散落重复数字，后续也只需要改这四张表。
  const METAL_FINISH = [
    M.boilerShell, M.boilerTrim, M.boilerBase,
    M.turbineUHP, M.turbineUHPTrim,
    M.turbineHP, M.turbineHPTrim,
    M.turbineIP, M.turbineIPTrim,
    M.turbineLP, M.turbineLPTrim,
    M.turbineLPB, M.turbineLPBTrim,
    M.generator, M.generatorTrim,
    M.condenser, M.condenserTrim,
    M.flueBox, M.flueBoxDark, M.chimneyBand, M.coolingTrim,
    M.pipeFlue, M.pumpWater, M.pumpCooling, M.insulator,
    M.coalShed, M.coalShedTrim, M.gisHall, M.gisTrim, M.pumpHouse
  ];

  const BARE_METAL_FINISH = [
    M.waterWall, M.superheater, M.reheater, M.economizer,
    M.rotor, M.rotorDisk, M.steel,
    M.pipeWater, M.pipeWaterLight, M.pipeCooling
  ];

  // 混凝土 / 防腐保温层：更粗糙、几乎不吃 sheen，靠近哑光水泥的颗粒感。
  const CONCRETE_FINISH = [
    M.coolingShell, M.chimney, M.turbinePlatform, M.turbineDeck, M.coolingInner
  ];

  // 程序化混凝土粗糙度贴图：大面 lathe 曲面在 HDR 下会显得像塑料，
  // 叠一张轻微的斑驳 + 颗粒，让反射被粗糙度打断。
  function createConcreteRoughnessTexture(seed) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#e4e4e4';
    ctx.fillRect(0, 0, size, size);

    const random = mulberry32(seed);
    for (let i = 0; i < 240; i += 1) {
      const radius = size * (0.02 + random() * 0.1);
      const x = random() * size;
      const y = random() * size;
      const tone = Math.round(196 + random() * 57);
      const blob = ctx.createRadialGradient(x, y, 0, x, y, radius);
      blob.addColorStop(0, `rgba(${tone},${tone},${tone},${(0.18 + random() * 0.32).toFixed(2)})`);
      blob.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
      ctx.fillStyle = blob;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < 2800; i += 1) {
      const tone = Math.round(202 + random() * 52);
      ctx.fillStyle = `rgba(${tone},${tone},${tone},0.32)`;
      ctx.fillRect(random() * size, random() * size, 1.5, 1.5);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(5, 7);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  // 程序化混凝土贴图：底色斑驳 + 竖向水渍 + 细颗粒。
  // 只靠 roughness 不足以去掉「塑料感」——水泥的识别度主要来自它的脏、斑和渗水竖纹。
  function createConcreteColorTexture(seed) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#c9c3b6';
    ctx.fillRect(0, 0, size, size);

    const random = mulberry32(seed);

    // 大块斑驳（偏暗的污渍）
    for (let i = 0; i < 90; i += 1) {
      const radius = size * (0.05 + random() * 0.16);
      const x = random() * size;
      const y = random() * size;
      const tone = Math.round(176 + random() * 34);
      const blob = ctx.createRadialGradient(x, y, 0, x, y, radius);
      blob.addColorStop(0, `rgba(${tone},${tone - 3},${tone - 8},${(0.12 + random() * 0.24).toFixed(2)})`);
      blob.addColorStop(1, `rgba(${tone},${tone - 3},${tone - 8},0)`);
      ctx.fillStyle = blob;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 竖向水渍：混凝土塔壳最典型的痕迹
    for (let i = 0; i < 46; i += 1) {
      const x = random() * size;
      const width = 1 + random() * 5;
      const top = random() * size * 0.5;
      const height = size * (0.25 + random() * 0.75);
      const tone = Math.round(168 + random() * 30);
      const streak = ctx.createLinearGradient(0, top, 0, top + height);
      streak.addColorStop(0, `rgba(${tone},${tone - 3},${tone - 7},0)`);
      streak.addColorStop(0.25, `rgba(${tone},${tone - 3},${tone - 7},${(0.08 + random() * 0.16).toFixed(2)})`);
      streak.addColorStop(1, `rgba(${tone},${tone - 3},${tone - 7},0)`);
      ctx.fillStyle = streak;
      ctx.fillRect(x, top, width, height);
    }

    // 细颗粒
    for (let i = 0; i < 4000; i += 1) {
      const tone = Math.round(198 + random() * 44);
      ctx.fillStyle = `rgba(${tone},${tone},${tone - 4},0.24)`;
      ctx.fillRect(random() * size, random() * size, 1.4, 1.4);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 6);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  const concreteRoughnessMap = createConcreteRoughnessTexture(3319);
  const concreteColorMap = createConcreteColorTexture(7727);

  METAL_FINISH.forEach((material) => {
    material.metalness = Math.min(0.92, material.metalness * 1.6);
    material.roughness = Math.max(0.14, material.roughness * 0.7);
    if (material.clearcoatRoughness !== undefined) {
      material.clearcoatRoughness = Math.max(0.1, material.clearcoatRoughness * 0.72);
    }
    material.envMapIntensity = Math.min(1.65, material.envMapIntensity * 1.22);
    material.needsUpdate = true;
  });

  BARE_METAL_FINISH.forEach((material) => {
    material.metalness = Math.min(0.97, material.metalness * 1.4);
    material.roughness = Math.max(0.1, material.roughness * 0.66);
    material.envMapIntensity = Math.min(1.75, material.envMapIntensity * 1.3);
    material.needsUpdate = true;
  });

  CONCRETE_FINISH.forEach((material) => {
    material.roughness = Math.min(0.99, material.roughness * 1.06);
    if (typeof material.sheen === 'number') {
      material.sheen = Math.min(material.sheen, 0.1);
    }
    material.envMapIntensity = Math.min(1, material.envMapIntensity * 0.92);
    material.needsUpdate = true;
  });

  // 只有真正的外露混凝土面才叠贴图；coolingInner 在塔内、面积小，不值得多两份采样。
  // 冷却塔壳体与烟囱用「底色 + 粗糙度」两张贴图，颜色交给贴图，材质色调回白色；
  // 汽机平台/甲板只叠粗糙度，保留原本更暗的漆面色调。
  [M.coolingShell, M.chimney].forEach((material) => {
    material.roughnessMap = concreteRoughnessMap;
    material.map = concreteColorMap;
    material.color.setHex(0xffffff);
    material.needsUpdate = true;
  });

  [M.turbinePlatform, M.turbineDeck].forEach((material) => {
    material.roughnessMap = concreteRoughnessMap;
    material.needsUpdate = true;
  });

  // ===========================================================================
  // 双主题核心：明亮实景 / 暗黑赛博
  // ===========================================================================
  // 两套主题各存一份「材质目标值」，切换时只按 0↔1 的进度插值：
  //   · light 快照在下面「暗黑化」之前采集 —— 等于项目原本的白天实景参数；
  //   · cyber 快照在暗黑化之后采集 —— 等于现有的赛博参数。
  // 主题只动取值，不改设备坐标、管线走向、负荷联动等任何业务逻辑。

  // 场景级（非材质）参数：天空、雾、灯光、曝光、泛光、暗角
  const THEME_LIGHT = {
    name: 'light',
    sky: 0xdfe9f2,
    fog: 0xdfe9f2,
    exposure: 0.95,
    ambient: { color: 0xcfe0ee, intensity: 0.24 },
    skyFill: { color: 0xdce9f4, groundColor: 0xa7b3b6, intensity: 0.32 },
    sun: { color: 0xfff4e4, intensity: 1.15 },
    coolFill: { color: 0xa9c3d6, intensity: 0.3 },
    rimLight: { color: 0xffffff, intensity: 0.12 },
    bloom: 0,
    vignette: 0.1,
    tint: 0xffffff
  };

  const THEME_CYBER = {
    name: 'cyber',
    sky: 0x070c16,
    fog: 0x070c16,
    exposure: 1.2,
    ambient: { color: 0x9fc4ff, intensity: 0.09 },
    skyFill: { color: 0x2a4d7a, groundColor: 0x05080f, intensity: 0.3 },
    sun: { color: 0x9fc4ff, intensity: 0.62 },
    coolFill: { color: 0x4fb8ff, intensity: 0.12 },
    rimLight: { color: 0x35d6ff, intensity: 0.35 },
    bloom: 1.2,
    vignette: 0.4,
    tint: 0x0a1626
  };

  const themeMaterials = new Map();   // material -> { light: 快照, cyber: 快照 }
  const themeTmpA = new THREE.Color();
  const themeTmpB = new THREE.Color();

  // 只记录「会被主题改动」的字段，纹理 / 贴图 / 着色器钩子一概不碰。
  function snapshotMaterial(material) {
    return {
      color: material.color ? material.color.getHex() : null,
      emissive: material.emissive ? material.emissive.getHex() : null,
      emissiveIntensity: typeof material.emissiveIntensity === 'number' ? material.emissiveIntensity : null,
      opacity: material.opacity,
      transparent: material.transparent,
      depthWrite: material.depthWrite,
      side: material.side,
      roughness: typeof material.roughness === 'number' ? material.roughness : null,
      metalness: typeof material.metalness === 'number' ? material.metalness : null,
      envMapIntensity: typeof material.envMapIntensity === 'number' ? material.envMapIntensity : null,
      clearcoat: typeof material.clearcoat === 'number' ? material.clearcoat : null,
      clearcoatRoughness: typeof material.clearcoatRoughness === 'number' ? material.clearcoatRoughness : null,
      transmission: typeof material.transmission === 'number' ? material.transmission : null
    };
  }

  // 以「当前值」为明亮主题快照（必须在暗黑化之前调用）
  function captureLightTheme(list) {
    if (!list) return;
    list.forEach((material) => {
      if (!material || material.isMaterial !== true) return;
      if (themeMaterials.has(material)) return;
      themeMaterials.set(material, { light: snapshotMaterial(material), cyber: null });
    });
  }

  // 后建的区域材质（构造值就是暗场值）需要显式给一套明亮参数。
  function registerThemePair(material, lightOverrides) {
    if (!material || material.isMaterial !== true) return;
    const light = Object.assign(snapshotMaterial(material), lightOverrides);
    themeMaterials.set(material, { light, cyber: snapshotMaterial(material) });
  }

  // 克隆材质（个别网格要单独改面朝向等参数）：主题参数与原材质保持一致，
  // 但 overrides 里的字段在两套主题下都保持固定，不会被主题覆盖。
  function cloneThemeMaterial(material, overrides) {
    const source = themeMaterials.get(material);
    const clone = material.clone();
    if (!source) return clone;
    const patch = overrides || {};
    themeMaterials.set(clone, {
      light: Object.assign({}, source.light, patch),
      cyber: Object.assign({}, source.cyber, patch)
    });
    Object.keys(patch).forEach((key) => {
      if (key === 'opacity' || key === 'transparent' || key === 'side' || key === 'depthWrite') {
        clone[key] = patch[key];
      }
    });
    clone.needsUpdate = true;
    return clone;
  }

  captureLightTheme(Object.values(M));

  // 明亮实景：地坪压深一档，远景才有地平线，设备也才有落脚感。
  const groundThemePair = themeMaterials.get(M.ground);
  if (groundThemePair) groundThemePair.light.color = 0x9aa39e;
  const sitePadThemePair = themeMaterials.get(M.sitePad);
  if (sitePadThemePair) sitePadThemePair.light.color = 0x97a19c;

  // ===========================================================================
  // 暗黑数字孪生主题（只改视觉，不动任何设备位置 / 尺寸 / 交互）
  // ===========================================================================

  const THEME = {
    edge: 0x54e8ff,
    glassTint: 0x1b6f9c,
    neonWater: 0x2ea8ff,
    neonWaterLight: 0x74d4ff,
    neonCooling: 0x14f0d4,
    neonFlue: 0x8fb4c8,
    solidTint: 0x27303d
  };

  // --- 1) 金属：暗场里不需要满强度的环境反射，否则会像白天一样发灰白 --------
  const dimEnvironment = (list, factor) => {
    list.forEach((material) => {
      if (!material || typeof material.envMapIntensity !== 'number') return;
      material.envMapIntensity *= factor;
      material.needsUpdate = true;
    });
  };
  dimEnvironment(METAL_FINISH, 0.42);
  dimEnvironment(BARE_METAL_FINISH, 0.5);
  dimEnvironment(CONCRETE_FINISH, 0.45);

  // --- 2) 非玻璃的实体（转子、发电机、凝汽器、钢结构、烟囱…）压成冷灰蓝 -----
  const SOLID_TINT = new THREE.Color(THEME.solidTint);
  const SOLID_MATERIALS = [
    M.generator, M.generatorTrim, M.condenser, M.condenserTrim,
    M.rotor, M.rotorDisk, M.steel, M.insulator,
    M.chimney, M.chimneyBand, M.flueBox, M.flueBoxDark, M.flueInner,
    M.turbinePlatform, M.turbineDeck,
    M.coalPile, M.coalShedTrim, M.gisTrim,
    M.pumpWater, M.pumpCooling, M.boilerBase, M.boilerInterior, M.furnaceWall,
    M.waterWall, M.superheater, M.reheater, M.economizer,
    M.coolingShell, M.coolingTrim, M.coolingInner, M.fill, M.fillEdge, M.basinWater,
    M.conductor
  ];
  SOLID_MATERIALS.forEach((material) => {
    if (!material) return;
    if (material.color) material.color.lerp(SOLID_TINT, 0.5);
    if (typeof material.envMapIntensity === 'number') material.envMapIntensity *= 0.55;
    if (material.emissive) {
      material.emissive.multiplyScalar(0.4);
    }
    material.needsUpdate = true;
  });

  // --- 3) 地面 / 场地：深蓝黑，靠一层网格提供「数字孪生」底纹 ---------------
  M.ground.color.setHex(0x070d16);
  M.ground.roughness = 0.95;
  M.ground.metalness = 0.08;
  M.ground.envMapIntensity = 0.1;
  M.ground.needsUpdate = true;

  M.sitePad.color.setHex(0x0a1526);
  M.sitePad.roughness = 0.9;
  M.sitePad.envMapIntensity = 0.12;
  M.sitePad.needsUpdate = true;

  // --- 4) 玻璃外壳：transmission + transparent，像一层全息玻璃罩 -------------
  // 只给「锅炉 / 五缸汽轮机 / 厂房」这些外壳，内部机理（转子、受热面、管道）保持实体。
  const GLASS_SHELLS = [
    M.boilerShell, M.boilerTrim,
    M.turbineUHP, M.turbineUHPTrim,
    M.turbineHP, M.turbineHPTrim,
    M.turbineIP, M.turbineIPTrim,
    M.turbineLP, M.turbineLPTrim,
    M.turbineLPB, M.turbineLPBTrim,
    M.gisHall, M.pumpHouse, M.coalShed
  ];

  GLASS_SHELLS.forEach((material) => {
    material.transmission = 0.45;   // 透射：背后设备能透出来
    material.thickness = 9;
    material.ior = 1.45;
    material.transparent = true;
    material.opacity = 0.2;         // 按需求固定 0.2
    material.depthWrite = false;    // 多层玻璃互不遮挡
    material.side = THREE.DoubleSide;
    material.roughness = 0.09;
    material.metalness = 0.18;
    material.clearcoat = 0.9;
    material.clearcoatRoughness = 0.08;
    material.color.setHex(0x0b2236);
    material.emissive = new THREE.Color(THEME.glassTint);
    material.emissiveIntensity = 2.4;
    material.envMapIntensity = 2.2;
    material.needsUpdate = true;
  });

  // --- 5) 三条循环管线：全部换成高亮自发光（泛光的主要来源）----------------
  const NEON_PIPES = [
    [M.pipeWater, THEME.neonWater, 1.05],
    [M.pipeWaterLight, THEME.neonWaterLight, 0.95],
    [M.pipeCooling, THEME.neonCooling, 1.05],
    [M.pipeFlue, THEME.neonFlue, 0.7],
    [M.pumpWater, THEME.neonWater, 0.8],
    [M.pumpCooling, THEME.neonCooling, 0.8]
  ];

  NEON_PIPES.forEach(([material, color, intensity]) => {
    material.color.setHex(0x050b14);
    material.emissive = new THREE.Color(color);
    material.emissiveIntensity = intensity;
    material.roughness = 0.35;
    material.metalness = 0.25;
    material.clearcoat = 0.2;
    material.clearcoatRoughness = 0.3;
    material.transmission = 0;
    material.envMapIntensity = 0.25;
    material.needsUpdate = true;
  });

  // 烟囱外壳：混凝土贴图本身偏亮，暗场里单独压成深蓝灰，否则全屏就它最亮
  M.chimney.color.setHex(0x2a3442);
  M.chimney.envMapIntensity = 0.5;
  M.chimney.needsUpdate = true;

  // 锅炉内件 / 汽机基础：给一点冷色自发光，玻璃罩里才看得见机体
  [M.boilerInterior, M.furnaceWall, M.turbinePlatform, M.turbineDeck].forEach((material) => {
    material.emissive = new THREE.Color(0x0b2436);
    material.emissiveIntensity = 0.55;
    material.needsUpdate = true;
  });

  // 能量流：本来就是自发光材质，暗场里把亮度再提一档，让它成为最亮的链
  M.energy.opacity = 1;
  M.energy.needsUpdate = true;
  M.energyGlow.opacity = 0.3;
  M.energyGlow.needsUpdate = true;

  // ---------------------------------------------------------------------------
  // 暗黑化完成 → 这一版取值就是「赛博」目标
  // ---------------------------------------------------------------------------
  themeMaterials.forEach((pair, material) => {
    pair.cyber = snapshotMaterial(material);
  });

  // 赛博模式下能量流的霓虹光晕再拉高一档（明亮模式回到 0.16 的原始值）
  const energyGlowPair = themeMaterials.get(M.energyGlow);
  if (energyGlowPair) energyGlowPair.cyber.opacity = 0.44;

  // ---------------------------------------------------------------------------
  // 主题切换引擎
  // ---------------------------------------------------------------------------
  const THEME_FADE_SECONDS = 0.5;   // 平滑过渡时长

  const themeState = {
    theme: 'light',   // 当前目标主题
    progress: 0,      // 0 = 明亮实景, 1 = 暗黑赛博（过渡中的实时进度）
    tween: null
  };

  const themeMix = (from, to, t) => from + (to - from) * t;

  function mixColorInto(target, lightHex, cyberHex, t) {
    themeTmpB.setHex(cyberHex);
    target.setHex(lightHex).lerp(themeTmpB, t);
  }

  // 单个材质：颜色 / 自发光 / 透明度 / 表面参数逐帧插值。
  // 布尔类属性（transparent / depthWrite / side）不插值，在 applyTheme 里一次性对齐，
  // 否则过渡期间会反复触发着色器重编译。
  function applyMaterialProgress(material, pair, t) {
    const light = pair.light;
    const cyber = pair.cyber;
    if (!light || !cyber) return;

    if (light.color !== null && cyber.color !== null && material.color) {
      themeTmpA.setHex(light.color);
      themeTmpB.setHex(cyber.color);
      material.color.copy(themeTmpA.lerp(themeTmpB, t));
    }
    if (light.emissive !== null && cyber.emissive !== null && material.emissive) {
      themeTmpA.setHex(light.emissive);
      themeTmpB.setHex(cyber.emissive);
      material.emissive.copy(themeTmpA.lerp(themeTmpB, t));
    }

    const numericKeys = [
      'opacity', 'roughness', 'metalness', 'envMapIntensity',
      'clearcoat', 'clearcoatRoughness', 'transmission', 'emissiveIntensity'
    ];
    for (let i = 0; i < numericKeys.length; i += 1) {
      const key = numericKeys[i];
      const from = light[key];
      const to = cyber[key];
      if (typeof from !== 'number' || typeof to !== 'number') continue;
      material[key] = themeMix(from, to, t);
    }
  }

  // 场景级参数：天空 / 雾 / 五盏灯 / 曝光 / 场地网格 / 外壳描边 / 泛光 / 暗角
  function applyThemeProgress(t) {
    themeMaterials.forEach((pair, material) => applyMaterialProgress(material, pair, t));

    mixColorInto(scene.background, THEME_LIGHT.sky, THEME_CYBER.sky, t);
    mixColorInto(scene.fog.color, THEME_LIGHT.fog, THEME_CYBER.fog, t);

    mixColorInto(ambient.color, THEME_LIGHT.ambient.color, THEME_CYBER.ambient.color, t);
    ambient.intensity = themeMix(THEME_LIGHT.ambient.intensity, THEME_CYBER.ambient.intensity, t);

    mixColorInto(skyFill.color, THEME_LIGHT.skyFill.color, THEME_CYBER.skyFill.color, t);
    mixColorInto(skyFill.groundColor, THEME_LIGHT.skyFill.groundColor, THEME_CYBER.skyFill.groundColor, t);
    skyFill.intensity = themeMix(THEME_LIGHT.skyFill.intensity, THEME_CYBER.skyFill.intensity, t);

    mixColorInto(sun.color, THEME_LIGHT.sun.color, THEME_CYBER.sun.color, t);
    sun.intensity = themeMix(THEME_LIGHT.sun.intensity, THEME_CYBER.sun.intensity, t);

    mixColorInto(coolFill.color, THEME_LIGHT.coolFill.color, THEME_CYBER.coolFill.color, t);
    coolFill.intensity = themeMix(THEME_LIGHT.coolFill.intensity, THEME_CYBER.coolFill.intensity, t);

    mixColorInto(rimLight.color, THEME_LIGHT.rimLight.color, THEME_CYBER.rimLight.color, t);
    rimLight.intensity = themeMix(THEME_LIGHT.rimLight.intensity, THEME_CYBER.rimLight.intensity, t);

    renderer.toneMappingExposure = themeMix(THEME_LIGHT.exposure, THEME_CYBER.exposure, t);

    // 场地网格线：赛博模式才出现，明亮模式完全隐藏
    if (siteGrid) {
      siteGrid.visible = t > 0.004;
      siteGrid.material.opacity = 0.5 * t;
    }

    // 外壳的霓虹描边：赛博模式才发光，明亮模式收掉，避免实景里出现一圈虚边
    if (themeEdgeGroup.material) {
      themeEdgeGroup.material.opacity = 0.62 * t;
      themeEdgeGroup.material.visible = t > 0.004;
    }

    // 泛光强度与主题绑定：明亮模式 0，赛博模式 1.2
    if (post.bloom) {
      post.bloom.strength = themeMix(THEME_LIGHT.bloom, THEME_CYBER.bloom, t);
    }
    if (post.output) {
      post.output.uniforms.uVignette.value = themeMix(THEME_LIGHT.vignette, THEME_CYBER.vignette, t);
      post.output.uniforms.uTint.value.setHex(THEME_LIGHT.tint);
      themeTmpB.setHex(THEME_CYBER.tint);
      post.output.uniforms.uTint.value.lerp(themeTmpB, t);
    }
  }

  // 切换主题：布尔属性立即对齐 + 区域楼宇配色立即切换，其余交给 0.5 秒过渡。
  // exact = true 时按目标主题的布尔值精确对齐（过渡结束 / 瞬时切换）；
  // exact = false 时过渡期间先用「透明 + 不写深度」，opacity 才能连续变化，
  // 否则从赛博切回明亮会在开头闪一帧实心深色外壳。
  function syncThemeMaterialFlags(themeName, exact) {
    const otherName = themeName === 'cyber' ? 'light' : 'cyber';
    themeMaterials.forEach((pair, material) => {
      const target = pair[themeName];
      const other = pair[otherName];
      if (!target) return;
      let dirty = false;

      const wantTransparent = exact ? target.transparent : (target.transparent || (other && other.transparent));
      const wantDepthWrite = exact ? target.depthWrite : (target.depthWrite && (!other || other.depthWrite));

      if (material.transparent !== wantTransparent) {
        material.transparent = wantTransparent;
        dirty = true;
      }
      if (material.depthWrite !== wantDepthWrite) {
        material.depthWrite = wantDepthWrite;
        dirty = true;
      }
      if (material.side !== target.side) {
        material.side = target.side;
        dirty = true;
      }
      if (dirty) material.needsUpdate = true;
    });
  }

  function applyTheme(theme, options) {
    const opts = options || {};
    const next = theme === 'cyber' ? 'cyber' : 'light';
    const goal = next === 'cyber' ? 1 : 0;
    const instant = opts.instant === true;

    themeState.theme = next;
    if (typeof state !== 'undefined' && state) state.theme = next;

    document.body.classList.toggle('theme-light', next === 'light');
    document.body.classList.toggle('theme-cyber', next === 'cyber');

    syncThemeMaterialFlags(next, instant);

    // 城市 / 厂房的亮灯配色 + 电网母线配色：一次性切换后重算一遍负荷联动，
    // 保证「负荷拖到 50% 城市熄灯」在两种主题下都照常工作。
    applyGridThemePalette(goal);
    applyGridLoad(state.load / 100);

    if (instant) {
      themeState.progress = goal;
      themeState.tween = null;
      applyThemeProgress(goal);
    } else {
      // 用真实时间戳而不是逐帧累加的 delta：低帧率机器上过渡也是 0.5 秒收住。
      themeState.tween = {
        from: themeState.progress,
        to: goal,
        startedAt: (typeof performance !== 'undefined' ? performance.now() : Date.now())
      };
    }

    if (typeof updateThemeButton === 'function') updateThemeButton();
  }

  // 调试 / 手动切换入口（截图脚本、控制台都能直接用）
  function toggleTheme() {
    applyTheme(themeState.theme === 'cyber' ? 'light' : 'cyber');
  }

  // ===========================================================================
  // 剖切平面与通用辅助函数
  // ===========================================================================

  const boilerCutNormal = new THREE.Vector3(-1, 0, -0.55).normalize();
  const boilerCutPoint = new THREE.Vector3(-124, 68, -15);
  const boilerClipPlane = new THREE.Plane(
    boilerCutNormal,
    -boilerCutNormal.dot(boilerCutPoint)
  );
  const turbineClipPlane = new THREE.Plane(
    new THREE.Vector3(0, -1, 0),
    20.2
  );

  const boilerClipMaterials = [
    M.boilerShell,
    M.boilerTrim,
    M.furnaceWall
  ];
  const turbineClipMaterials = [
    M.turbineUHP,
    M.turbineUHPTrim,
    M.turbineHP,
    M.turbineHPTrim,
    M.turbineIP,
    M.turbineIPTrim,
    M.turbineLP,
    M.turbineLPTrim,
    M.turbineLPB,
    M.turbineLPBTrim
  ];

  const UP = new THREE.Vector3(0, 1, 0);
  const unitBarGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
  const unitPipeGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  const jointGeometry = new THREE.SphereGeometry(1, 12, 8);
  const arrowGeometry = new THREE.ConeGeometry(1, 1, 10, 1, false);

  function addBox(parent, width, height, depth, x, y, z, material, options = {}) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      material
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = options.castShadow !== false;
    mesh.receiveShadow = options.receiveShadow !== false;
    parent.add(mesh);
    return mesh;
  }

  function addCylinder(
    parent,
    radiusTop,
    radiusBottom,
    height,
    x,
    y,
    z,
    material,
    options = {}
  ) {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(
        radiusTop,
        radiusBottom,
        height,
        options.segments || 28,
        1,
        options.openEnded || false
      ),
      material
    );
    mesh.position.set(x, y, z);
    if (options.axis === 'x') {
      mesh.rotation.z = Math.PI / 2;
    } else if (options.axis === 'z') {
      mesh.rotation.x = Math.PI / 2;
    }
    mesh.castShadow = options.castShadow !== false;
    mesh.receiveShadow = options.receiveShadow !== false;
    parent.add(mesh);
    return mesh;
  }

  function addTorus(parent, radius, tube, x, y, z, material, options = {}) {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, options.radialSegments || 8, options.tubularSegments || 64),
      material
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.castShadow = options.castShadow === true;
    mesh.receiveShadow = options.receiveShadow === true;
    parent.add(mesh);
    return mesh;
  }

  function setClipping(materials, plane, enabled) {
    materials.forEach((material) => {
      material.clippingPlanes = enabled ? [plane] : [];
      material.clipShadows = false;
      material.needsUpdate = true;
    });
  }

  function addArrowhead(parent, origin, direction, size, material, options = {}) {
    const dir = direction.clone().normalize();
    const cone = new THREE.Mesh(arrowGeometry, material);
    const height = size * 2.4;
    cone.scale.set(size, height, size);
    cone.position.copy(origin).addScaledVector(dir, height * 0.26);
    cone.quaternion.setFromUnitVectors(UP, dir);
    cone.castShadow = false;
    cone.receiveShadow = false;
    if (options.depthTest === false) {
      material.depthTest = false;
      material.depthWrite = false;
    }
    parent.add(cone);
    return cone;
  }

  const flowPaths = [];
  // 流动光点的颜色：暗场里用饱和霓虹色，不要接近白（白点在泛光下会糊成一团）。
  const flowStyles = new Map([
    [M.pipeWater, { color: 0x6fc8ff, speed: 26, sizeScale: 1.6 }],
    [M.pipeWaterLight, { color: 0x9adcff, speed: 28, sizeScale: 1.6 }],
    [M.pipeCooling, { color: 0x5cffe6, speed: 24, sizeScale: 1.6 }],
    [M.pipeFlue, { color: 0xa9c8da, speed: 18, sizeScale: 1.4 }]
  ]);

  function addPipe(points, radius, material, parent, options = {}) {
    const group = new THREE.Group();
    const vectors = points.map((point) => (
      point.isVector3 ? point.clone() : new THREE.Vector3(point[0], point[1], point[2])
    ));
    const arrows = options.arrows !== false;
    const arrowEvery = options.arrowEvery || 1;

    for (let i = 0; i < vectors.length - 1; i += 1) {
      const start = vectors[i];
      const end = vectors[i + 1];
      const direction = new THREE.Vector3().subVectors(end, start);
      const length = direction.length();

      if (length < 0.001) continue;
      direction.normalize();

      const segment = new THREE.Mesh(unitPipeGeometry, material);
      segment.position.copy(start).addScaledVector(direction, length * 0.5);
      segment.quaternion.setFromUnitVectors(UP, direction);
      segment.scale.set(radius, length, radius);
      segment.castShadow = false;
      segment.receiveShadow = false;
      group.add(segment);

      if (i > 0) {
        const joint = new THREE.Mesh(jointGeometry, material);
        joint.position.copy(start);
        joint.scale.setScalar(radius * 1.13);
        joint.castShadow = false;
        joint.receiveShadow = false;
        group.add(joint);
      }

      if (arrows && length > 14 && i % arrowEvery === 0) {
        const arrowPos = start.clone().addScaledVector(direction, length * (options.arrowT || 0.54));
        addArrowhead(group, arrowPos, direction, radius * 2.35, material);
      }
    }

    parent.add(group);

    const flowStyle = flowStyles.get(material);
    if (flowStyle && radius >= 0.35 && options.flow !== false) {
      flowPaths.push({
        points: vectors.map((point) => point.clone()),
        radius,
        color: flowStyle.color,
        speed: options.flowSpeed || flowStyle.speed,
        size: Math.max(0.8, radius * flowStyle.sizeScale)
      });
    }

    return group;
  }

  function addBarInstances(group, bars, material) {
    const mesh = new THREE.InstancedMesh(unitBarGeometry, material, bars.length);
    const position = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const matrix = new THREE.Matrix4();

    bars.forEach((bar, index) => {
      direction.subVectors(bar.b, bar.a);
      const length = direction.length();
      position.addVectors(bar.a, bar.b).multiplyScalar(0.5);
      quaternion.setFromUnitVectors(UP, direction.normalize());
      scale.set(bar.radius, length, bar.radius);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
    });

    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // ===========================================================================
  // 场地与设备基础
  // ===========================================================================

  const ground = new THREE.Mesh(
    // 场地放大到 6000：地面边缘要落在雾的远端之外，否则俯视时会看见一块「浮板」。
    new THREE.PlaneGeometry(6000, 6000),
    M.ground
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  function addSitePad(radius, x, z, opacity) {
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 64),
      M.sitePad
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.018, z);
    pad.receiveShadow = true;
    if (opacity !== undefined) {
      pad.material = pad.material.clone();
      pad.material.transparent = true;
      pad.material.opacity = opacity;
    }
    scene.add(pad);
    return pad;
  }

  // 煤场与 GIS 都是长条形厂房，用地坪用矩形比圆地坪更贴近总平面。
  function addSiteRect(width, depth, x, z) {
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      M.sitePad
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.02, z);
    pad.receiveShadow = true;
    scene.add(pad);
    return pad;
  }

  addSitePad(43, LAYOUT.boiler.x, LAYOUT.boiler.z);
  addSiteRect(240, 100, LAYOUT.turbine.x + 23, LAYOUT.turbine.z);
  addSiteRect(170, 306, LAYOUT.coalYard.x, LAYOUT.coalYard.z);
  addSiteRect(210, 132, LAYOUT.gis.x, LAYOUT.gis.z);
  addSiteRect(96, 64, LAYOUT.pumpHouse.x, LAYOUT.pumpHouse.z);

  // ===========================================================================
  // 锅炉与内部受热面
  // ===========================================================================

  const boilerRoot = new THREE.Group();
  boilerRoot.position.copy(LAYOUT.boiler);
  plantRoot.add(boilerRoot);

  const boilerInternals = new THREE.Group();
  boilerRoot.add(boilerInternals);

  const boilerBaseHeight = 6;
  const boilerCapHeight = 1.4;
  const boilerBodyHeight = BOILER_HEIGHT - boilerBaseHeight - boilerCapHeight;
  const boilerBodyHalf = 16;
  const boilerInnerHalf = 13.6;

  addBox(
    boilerRoot,
    44,
    boilerBaseHeight,
    44,
    0,
    boilerBaseHeight / 2,
    0,
    M.boilerBase
  );

  addBox(
    boilerRoot,
    32,
    boilerBodyHeight,
    32,
    0,
    boilerBaseHeight + boilerBodyHeight / 2,
    0,
    M.boilerShell
  );

  addBox(
    boilerRoot,
    36,
    boilerCapHeight,
    36,
    0,
    BOILER_HEIGHT - boilerCapHeight / 2,
    0,
    M.boilerTrim
  );

  [34, 58, 82, 106].forEach((y) => {
    addBox(boilerRoot, 33.2, 1.1, 33.2, 0, y, 0, M.boilerTrim);
  });

  // 炉膛：暗色耐热壁面与底部火床。
  addBox(
    boilerInternals,
    28,
    0.9,
    28,
    0,
    7.6,
    0,
    M.boilerInterior,
    { castShadow: false }
  );
  addBox(
    boilerInternals,
    27,
    80,
    0.8,
    0,
    47,
    -boilerInnerHalf + 0.4,
    M.furnaceWall,
    { castShadow: false }
  );
  addBox(
    boilerInternals,
    0.8,
    80,
    27,
    -boilerInnerHalf + 0.4,
    47,
    0,
    M.furnaceWall,
    { castShadow: false }
  );
  addBox(
    boilerInternals,
    0.8,
    80,
    27,
    boilerInnerHalf - 0.4,
    47,
    0,
    M.furnaceWall,
    { castShadow: false }
  );

  addBox(
    boilerInternals,
    18,
    0.5,
    18,
    0,
    8.2,
    0,
    M.ember,
    { castShadow: false }
  );

  [-6, 0, 6].forEach((offset, index) => {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(4.8 - index * 0.4, 28 + index * 5, 12, 1, true),
      M.flame
    );
    flame.position.set(offset, 23 + index * 2, -1);
    flame.rotation.y = index * 0.8;
    flame.castShadow = false;
    boilerInternals.add(flame);
  });

  const furnaceLight = new THREE.PointLight(0xffa45f, 0.72, 54, 2);
  furnaceLight.position.set(0, 38, 2);
  boilerInternals.add(furnaceLight);

  // 水冷壁：沿炉膛四侧的细管束与上下集箱。
  const waterWallPositions = [];
  for (let i = -4; i <= 4; i += 1) {
    const offset = i * 3.1;
    waterWallPositions.push([-boilerInnerHalf + 0.9, 51, offset]);
    waterWallPositions.push([boilerInnerHalf - 0.9, 51, offset]);
    waterWallPositions.push([offset, 51, -boilerInnerHalf + 0.9]);
  }
  waterWallPositions.forEach(([x, y, z]) => {
    addCylinder(
      boilerInternals,
      0.28,
      0.28,
      83,
      x,
      y,
      z,
      M.waterWall,
      { segments: 8, castShadow: false }
    );
  });
  addBox(boilerInternals, 27.5, 1, 1.2, 0, 9.6, -boilerInnerHalf + 0.4, M.waterWall, { castShadow: false });
  addBox(boilerInternals, 27.5, 1, 1.2, 0, 9.6, boilerInnerHalf - 0.4, M.waterWall, { castShadow: false });
  addBox(boilerInternals, 1.2, 1, 27.5, -boilerInnerHalf + 0.4, 9.6, 0, M.waterWall, { castShadow: false });
  addBox(boilerInternals, 1.2, 1, 27.5, boilerInnerHalf - 0.4, 9.6, 0, M.waterWall, { castShadow: false });
  addBox(boilerInternals, 27.5, 1, 1.2, 0, 92.4, -boilerInnerHalf + 0.4, M.waterWall, { castShadow: false });
  addBox(boilerInternals, 1.2, 1, 27.5, -boilerInnerHalf + 0.4, 92.4, 0, M.waterWall, { castShadow: false });
  addBox(boilerInternals, 1.2, 1, 27.5, boilerInnerHalf - 0.4, 92.4, 0, M.waterWall, { castShadow: false });

  function createTubeBank(parent, y, zPositions, material, xLength, radius, options = {}) {
    const headerOffset = xLength / 2 + 0.8;
    zPositions.forEach((z, index) => {
      addCylinder(
        parent,
        radius,
        radius,
        xLength,
        0,
        y + index * (options.rowGap || 1.6),
        z,
        material,
        { axis: 'x', segments: 10, castShadow: false }
      );
    });
    addCylinder(
      parent,
      0.48,
      0.48,
      Math.abs(zPositions[zPositions.length - 1] - zPositions[0]) + 3.2,
      -headerOffset,
      y + (zPositions.length - 1) * (options.rowGap || 1.6) / 2,
      (zPositions[0] + zPositions[zPositions.length - 1]) / 2,
      material,
      { axis: 'z', segments: 10, castShadow: false }
    );
    addCylinder(
      parent,
      0.48,
      0.48,
      Math.abs(zPositions[zPositions.length - 1] - zPositions[0]) + 3.2,
      headerOffset,
      y + (zPositions.length - 1) * (options.rowGap || 1.6) / 2,
      (zPositions[0] + zPositions[zPositions.length - 1]) / 2,
      material,
      { axis: 'z', segments: 10, castShadow: false }
    );
  }

  // 再热器位于过热器下方，二者都布置在炉膛上部的烟气通道中。
  createTubeBank(boilerInternals, 82, [-12, -8.6, -5.2, -1.8], M.reheater, 23, 0.42, { rowGap: 2.2 });
  createTubeBank(boilerInternals, 96, [-12, -8.6, -5.2, -1.8], M.superheater, 23, 0.44, { rowGap: 2.2 });
  createTubeBank(boilerInternals, 112, [-12, -8.6, -5.2, -1.8], M.economizer, 23, 0.4, { rowGap: 2.2 });

  // 省煤器的鳍片示意。
  for (let i = 0; i < 4; i += 1) {
    addBox(
      boilerInternals,
      23.6,
      4.4,
      0.45,
      0,
      117.4,
      -12 + i * 3.4,
      M.economizer,
      { castShadow: false }
    );
  }

  // 锅炉内部蓝色水汽流程：省煤器 -> 水冷壁 -> 过热器（内部示意）。
  addPipe(
    [
      [-11.5, 115.5, 5.5],
      [-11.5, 96.5, 5.5],
      [-11.5, 92.4, 2.2]
    ],
    0.3,
    M.pipeWater,
    boilerInternals,
    { arrows: true, arrowT: 0.55 }
  );
  addPipe(
    [
      [-11.5, 95.8, 2.2],
      [-11.5, 97.2, -3]
    ],
    0.3,
    M.pipeWater,
    boilerInternals,
    { arrows: false }
  );

  // 炉膛到过热器/再热器/省煤器的烟气流程示意，最后从炉顶引出。
  const boilerGasInternal = [
    [-1.5, 55, -12.4],
    [-1.5, 82, -12.4],
    [-1.5, 96, -12.4],
    [-1.5, 118, -12.4],
    [-1.5, 126, -18]
  ];
  addPipe(
    boilerGasInternal,
    0.34,
    M.pipeFlue,
    boilerInternals,
    { arrows: true, arrowT: 0.62 }
  );

  // ===========================================================================
  // 汽轮发电机组：五缸四排汽（超高压 / 高压 / 中压 / 低压 A / 低压 B）+ 发电机
  // ===========================================================================
  // 一次再热机组是「高压缸 + 中压缸 + 低压缸」三缸；超超临界二次再热机组做成五缸四排汽：
  // 超高压缸承担一级再热前的做功段，之后依次是高压缸、中压缸、两个双流低压缸，
  // 两个低压缸各两个排汽口，合计四排汽。缸位沿 X 轴（东西向）排布，发电机在最东端。

  const turbineRoot = new THREE.Group();
  turbineRoot.position.copy(LAYOUT.turbine);
  plantRoot.add(turbineRoot);

  const TURBINE_SHAFT_Y = 17;

  // 五个汽缸：超高压 / 高压 / 中压 / 低压 A / 低压 B。
  // 缸径整体加粗约 25%（原来是 4.4/6.0/7.8/10.2/10.2，1000MW 机组看着像牙签），
  // 同时把轴线从 14 抬到 17，保证最粗的低压缸底部仍落在台板之上。
  const TURBINE_STAGES = [
    { id: 'uhp', x: -58, radius: 5.6, length: 15, disks: 3, body: M.turbineUHP, trim: M.turbineUHPTrim },
    { id: 'hp', x: -32, radius: 7.6, length: 21, disks: 4, body: M.turbineHP, trim: M.turbineHPTrim },
    { id: 'ip', x: -4, radius: 9.8, length: 24, disks: 5, body: M.turbineIP, trim: M.turbineIPTrim },
    { id: 'lpA', x: 28, radius: 12.8, length: 30, disks: 4, body: M.turbineLP, trim: M.turbineLPTrim },
    { id: 'lpB', x: 64, radius: 12.8, length: 30, disks: 4, body: M.turbineLPB, trim: M.turbineLPBTrim }
  ];

  const TURBINE_DECK_CENTER = 23;
  const GENERATOR_X = 97;

  // 基础：三级放脚的厚混凝土承台（230 宽 → 214 → 202），像真实汽机岛那样一级级收上去，
  // 台板顶面 4.1，正好托住最低的低压缸（缸底 4.2）。
  addBox(turbineRoot, 232, 1.1, 78, TURBINE_DECK_CENTER, 0.55, 0, M.turbinePlatform);
  addBox(turbineRoot, 214, 1.6, 60, TURBINE_DECK_CENTER, 1.9, 0, M.turbinePlatform);
  addBox(turbineRoot, 202, 1.4, 50, TURBINE_DECK_CENTER, 3.4, 0, M.turbineDeck);

  const turbineFillLight = new THREE.PointLight(0xfff1dc, 0.32, 44, 2);
  turbineFillLight.position.set(14, 30, 2);
  turbineRoot.add(turbineFillLight);

  function addCasing(parent, x, radius, length, bodyMaterial, trimMaterial) {
    addCylinder(
      parent,
      radius,
      radius,
      length,
      x,
      TURBINE_SHAFT_Y,
      0,
      bodyMaterial,
      { axis: 'x', segments: 40, castShadow: true }
    );

    [-length / 2 + 0.8, 0, length / 2 - 0.8].forEach((offset) => {
      addCylinder(
        parent,
        radius + 0.38,
        radius + 0.38,
        1.05,
        x + offset,
        TURBINE_SHAFT_Y,
        0,
        trimMaterial,
        { axis: 'x', segments: 40, castShadow: true }
      );
    });
  }

  // 五个汽缸统一走同一个循环，缸径、长度、配色都由 TURBINE_STAGES 驱动。
  TURBINE_STAGES.forEach((stage) => {
    addCasing(turbineRoot, stage.x, stage.radius, stage.length, stage.body, stage.trim);
  });

  // 高压段（超高压/高压/中压）缸体直径小，离台板还有一段高差，用一条机座垫平。
  addBox(turbineRoot, 96, 9, 18, -31, 4.5, 0, M.generatorTrim, { castShadow: false });

  // 发电机与端盖。
  addCylinder(
    turbineRoot,
    10.2,
    10.2,
    24,
    GENERATOR_X,
    TURBINE_SHAFT_Y,
    0,
    M.generator,
    { axis: 'x', segments: 36, castShadow: true }
  );
  [-12, 0, 12].forEach((offset) => {
    addCylinder(
      turbineRoot,
      10.5,
      10.5,
      0.9,
      GENERATOR_X + offset,
      TURBINE_SHAFT_Y,
      0,
      M.generatorTrim,
      { axis: 'x', segments: 36, castShadow: false }
    );
  });
  addCylinder(
    turbineRoot,
    7.6,
    7.6,
    1.8,
    GENERATOR_X + 13,
    TURBINE_SHAFT_Y,
    0,
    M.generatorTrim,
    { axis: 'x', segments: 32, castShadow: false }
  );

  // 转子与各级叶轮：一根通轴贯穿五个汽缸，每缸按缸内长度均布叶轮盘。
  addCylinder(
    turbineRoot,
    1.15,
    1.15,
    184,
    22,
    TURBINE_SHAFT_Y,
    0,
    M.rotor,
    { axis: 'x', segments: 20, castShadow: false }
  );

  TURBINE_STAGES.forEach((stage) => {
    const diskRadius = stage.radius * 0.72;
    const span = stage.length - 4.5;
    const step = span / Math.max(1, stage.disks - 1);
    for (let i = 0; i < stage.disks; i += 1) {
      addCylinder(
        turbineRoot,
        diskRadius,
        diskRadius,
        0.62,
        stage.x - span / 2 + i * step,
        TURBINE_SHAFT_Y,
        0,
        M.rotorDisk,
        { axis: 'x', segments: 24, castShadow: false }
      );
    }
  });

  // 轴承座与联轴器：机头、高压—中压之间、低压 B—发电机之间各一处。
  addBox(turbineRoot, 10, 8.8, 12, -70, 7.9, 0, M.generatorTrim, { castShadow: false });
  addBox(turbineRoot, 8, 8.8, 12, -19, 7.9, 0, M.generatorTrim, { castShadow: false });
  addBox(turbineRoot, 10, 7.8, 12, 82, 7.4, 0, M.generatorTrim, { castShadow: false });
  addCylinder(
    turbineRoot,
    3.1,
    3.1,
    3.2,
    80,
    TURBINE_SHAFT_Y,
    0,
    M.rotor,
    { axis: 'x', segments: 20, castShadow: false }
  );

  // 凝汽器（与汽轮机分开建模，便于看清蓝色与青色接口）。
  const condenserRoot = new THREE.Group();
  condenserRoot.position.copy(LAYOUT.condenser);
  plantRoot.add(condenserRoot);

  addBox(condenserRoot, 34, 1.8, 20, 0, 0.9, 0, M.condenserTrim);
  addCylinder(
    condenserRoot,
    8.6,
    8.6,
    32,
    0,
    8.2,
    0,
    M.condenser,
    { axis: 'x', segments: 36, castShadow: true }
  );
  [-16.5, 16.5].forEach((x) => {
    addCylinder(
      condenserRoot,
      9.2,
      9.2,
      1,
      x,
      8.2,
      0,
      M.condenserTrim,
      { axis: 'x', segments: 36, castShadow: true }
    );
  });
  addBox(condenserRoot, 17, 5.2, 14, 0, 5.1, 0, M.condenserTrim, { castShadow: false });
  addCylinder(
    condenserRoot,
    6.2,
    6.2,
    2.4,
    0,
    16,
    0,
    M.condenserTrim,
    { segments: 24, castShadow: false }
  );

  // 给水泵与循环水泵。
  const feedPump = new THREE.Group();
  feedPump.position.set(-2, 0, 102);
  plantRoot.add(feedPump);
  addBox(feedPump, 13, 1.5, 10, 0, 0.75, 0, M.condenserTrim, { castShadow: false });
  addCylinder(
    feedPump,
    3.8,
    3.8,
    7,
    0,
    4.5,
    0,
    M.pumpWater,
    { axis: 'z', segments: 24, castShadow: false }
  );
  addBox(feedPump, 5, 4.4, 5.5, 0, 6.6, 2.4, M.pumpWater, { castShadow: false });

  // ===========================================================================
  // 海水直流冷却：循环水泵房 + 取排水管
  // ===========================================================================
  // 北仑这类海滨电厂不做冷却塔，而是「海水直流冷却」：海水自取水口进 -> 循环水泵房增压
  // -> 凝汽器管侧换热 -> 温排水口排回海里，一次通过。所以厂区里没有双曲线冷却塔，
  // 只有主厂房西北侧的一座循环水泵房，加上向北缘（海侧）延伸的青色取排水管。

  const pumpHouseRoot = new THREE.Group();
  pumpHouseRoot.position.copy(LAYOUT.pumpHouse);
  plantRoot.add(pumpHouseRoot);

  const PUMP_HOUSE_W = 64;
  const PUMP_HOUSE_D = 36;
  const PUMP_HOUSE_H = 17;
  const PUMP_HOUSE_TOP = 1.6 + PUMP_HOUSE_H;

  addBox(pumpHouseRoot, PUMP_HOUSE_W + 8, 1.6, PUMP_HOUSE_D + 8, 0, 0.8, 0, M.flueBoxDark);
  addBox(pumpHouseRoot, PUMP_HOUSE_W, PUMP_HOUSE_H, PUMP_HOUSE_D, 0, 1.6 + PUMP_HOUSE_H / 2, 0, M.pumpHouse);
  // 深色屋面板 + 女儿墙
  addBox(pumpHouseRoot, PUMP_HOUSE_W - 3, 0.8, PUMP_HOUSE_D - 3, 0, PUMP_HOUSE_TOP + 0.4, 0, M.flueInner, { castShadow: false });
  [1, -1].forEach((side) => {
    addBox(pumpHouseRoot, PUMP_HOUSE_W + 2, 1.8, 1.4, 0, PUMP_HOUSE_TOP + 0.9, side * (PUMP_HOUSE_D / 2 + 0.4), M.flueBoxDark);
    addBox(pumpHouseRoot, 1.4, 1.8, PUMP_HOUSE_D + 2, side * (PUMP_HOUSE_W / 2 + 0.4), PUMP_HOUSE_TOP + 0.9, 0, M.flueBoxDark);
  });
  // 南立面 5 个机组检修门
  for (let i = 0; i < 5; i += 1) {
    addBox(pumpHouseRoot, 6.5, 10.5, 1.2, -PUMP_HOUSE_W / 2 + 9 + i * 11.5, 1.6 + 5.25, PUMP_HOUSE_D / 2 + 0.4, M.flueBoxDark);
  }
  // 屋顶排气孔
  [-18, 18].forEach((x) => {
    addCylinder(pumpHouseRoot, 2.6, 2.6, 2.4, x, PUMP_HOUSE_TOP + 1.2, 0, M.flueBoxDark, { segments: 14 });
  });

  // ===========================================================================
  // 烟气处理岛：SCR -> 空预器 -> 电除尘 -> 脱硫塔 -> 烟囱
  // ===========================================================================

  const flueRoot = new THREE.Group();
  plantRoot.add(flueRoot);

  const flueGroups = {
    scr: new THREE.Group(),
    aph: new THREE.Group(),
    esp: new THREE.Group(),
    fgd: new THREE.Group(),
    stack: new THREE.Group()
  };
  Object.values(flueGroups).forEach((group) => flueRoot.add(group));

  flueGroups.scr.position.copy(LAYOUT.scr);
  addBox(flueGroups.scr, 26, 2.4, 20, 0, 1.2, 0, M.flueBoxDark);
  addBox(flueGroups.scr, 22, 28, 18, 0, 16.4, 0, M.flueBox);
  addBox(flueGroups.scr, 23.4, 1.2, 19.4, 0, 31.2, 0, M.flueBoxDark);
  for (let i = 0; i < 3; i += 1) {
    addBox(flueGroups.scr, 18.8, 0.38, 0.3, 0, 10 + i * 6.2, 9.2, M.flueInner, { castShadow: false });
  }

  flueGroups.aph.position.copy(LAYOUT.aph);
  addBox(flueGroups.aph, 26, 2.2, 26, 0, 1.1, 0, M.flueBoxDark);
  addCylinder(
    flueGroups.aph,
    10.5,
    10.5,
    23,
    0,
    13.2,
    0,
    M.flueBox,
    { segments: 40, castShadow: true }
  );
  addCylinder(
    flueGroups.aph,
    8.2,
    8.2,
    24.2,
    0,
    13.2,
    0,
    M.flueBoxDark,
    { segments: 32, castShadow: false }
  );
  addCylinder(
    flueGroups.aph,
    8.9,
    8.9,
    0.8,
    0,
    13.2,
    10.3,
    M.flueInner,
    { axis: 'z', segments: 32, castShadow: false }
  );

  flueGroups.esp.position.copy(LAYOUT.esp);
  addBox(flueGroups.esp, 44, 2.2, 28, 0, 1.1, 0, M.flueBoxDark);
  addBox(flueGroups.esp, 38, 31, 24, 0, 17.7, 0, M.flueBox);
  addBox(flueGroups.esp, 39.4, 1.2, 25.4, 0, 33.8, 0, M.flueBoxDark);
  for (let i = 0; i < 5; i += 1) {
    addCylinder(
      flueGroups.esp,
      0.17,
      0.17,
      35,
      -14 + i * 7,
      17.5,
      12.3,
      M.flueBoxDark,
      { segments: 6, castShadow: false }
    );
  }

  flueGroups.fgd.position.copy(LAYOUT.fgd);
  addCylinder(
    flueGroups.fgd,
    13.5,
    13.5,
    2.2,
    0,
    1.1,
    0,
    M.flueBoxDark,
    { segments: 40, castShadow: true }
  );
  addCylinder(
    flueGroups.fgd,
    12,
    12,
    53,
    0,
    28.7,
    0,
    M.flueBox,
    { segments: 44, castShadow: true }
  );
  const fgdDome = new THREE.Mesh(
    new THREE.SphereGeometry(12, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    M.flueBox
  );
  fgdDome.position.set(0, 55.2, 0);
  fgdDome.castShadow = true;
  flueGroups.fgd.add(fgdDome);
  [18, 36, 48].forEach((y) => {
    addTorus(
      flueGroups.fgd,
      12.15,
      0.38,
      0,
      y,
      0,
      M.flueBoxDark,
      { radialSegments: 5, tubularSegments: 50, castShadow: false }
    );
  });

  // 双管集束烟囱：混凝土外壳是一段大锥壳（口部敞开），里面立两根钢内筒排烟管；
  // 内筒顶标高 240，比外壳口高出一截，俯视时能看见两根管口各冒一股烟。
  flueGroups.stack.position.copy(LAYOUT.stack);

  const STACK_SHELL_BOTTOM = 3;
  // 混凝土外筒本身拉到 237（口部标高 240，与 STACK_HEIGHT 一致）。
  // 之前外筒只到 215，只有两根内筒露到 240，远看就成了「矮粗筒 + 两根细烟管」；
  // 现在整筒高 240 ≈ 锅炉 130 的 1.85 倍，地标感才立得住。
  const STACK_SHELL_HEIGHT = 237;
  const STACK_SHELL_R_BOTTOM = 23;
  const STACK_SHELL_R_TOP = 12;
  // 内筒顶（烟气出口）比外筒口再高出一点，俯视时能看到两根管口
  const STACK_TIP = 250;
  const stackRadiusAt = (y) => STACK_SHELL_R_BOTTOM
    + ((STACK_SHELL_R_TOP - STACK_SHELL_R_BOTTOM) * (y - STACK_SHELL_BOTTOM)) / STACK_SHELL_HEIGHT;

  // 锥壳要能从口部看进内壁，单独复制一份双面材质（不动 M.chimney 本身）。
  const stackShellMaterial = cloneThemeMaterial(M.chimney, { side: THREE.DoubleSide });

  // 环形基础
  addCylinder(
    flueGroups.stack,
    27,
    25,
    3,
    0,
    1.5,
    0,
    M.flueBoxDark,
    { segments: 48, castShadow: true }
  );

  const stackShell = new THREE.Mesh(
    new THREE.CylinderGeometry(
      STACK_SHELL_R_TOP,
      STACK_SHELL_R_BOTTOM,
      STACK_SHELL_HEIGHT,
      56,
      1,
      true
    ),
    stackShellMaterial
  );
  stackShell.position.y = STACK_SHELL_BOTTOM + STACK_SHELL_HEIGHT / 2;
  stackShell.castShadow = true;
  stackShell.receiveShadow = true;
  flueGroups.stack.add(stackShell);

  // 壳底：挡住穿帮，往里看是一层暗色底面。
  const stackFloor = new THREE.Mesh(
    new THREE.CircleGeometry(STACK_SHELL_R_BOTTOM - 1.5, 40),
    M.flueInner
  );
  stackFloor.rotation.x = -Math.PI / 2;
  stackFloor.position.y = 4;
  flueGroups.stack.add(stackFloor);

  // 三道环梁（按筒高比例分布）
  [78, 168, 222].forEach((y) => {
    addTorus(
      flueGroups.stack,
      stackRadiusAt(y) + 0.4,
      0.5,
      0,
      y,
      0,
      M.chimneyBand,
      { radialSegments: 5, tubularSegments: 56, castShadow: false }
    );
  });

  // 两根排烟内筒 + 顶口加劲环（内筒顶标高 STACK_TIP，比外筒口高出 10）
  [-7, 7].forEach((x) => {
    addCylinder(
      flueGroups.stack,
      4.6,
      4.6,
      STACK_TIP - 4,
      x,
      4 + (STACK_TIP - 4) / 2,
      0,
      M.steel,
      { segments: 28, castShadow: true }
    );
    addTorus(
      flueGroups.stack,
      4.9,
      0.34,
      x,
      STACK_TIP - 1,
      0,
      M.chimneyBand,
      { radialSegments: 5, tubularSegments: 24, castShadow: false }
    );
  });

  // 烟气内部通道与外部处理流程。
  const flueGasPath = [
    [LAYOUT.boiler.x, 126, LAYOUT.boiler.z - 18],
    [LAYOUT.boiler.x + 20, 125, LAYOUT.boiler.z - 44],
    [LAYOUT.boiler.x + 51, 60, -90],
    [LAYOUT.boiler.x + 66, 14, -105],
    [LAYOUT.scr.x - 4, 12, LAYOUT.scr.z + 9],
    [LAYOUT.scr.x + 13, 12, LAYOUT.scr.z],
    [LAYOUT.aph.x - 12, 12, LAYOUT.aph.z],
    [LAYOUT.aph.x + 12, 12, LAYOUT.aph.z],
    [LAYOUT.esp.x - 21, 12, LAYOUT.esp.z],
    [LAYOUT.esp.x + 21, 12, LAYOUT.esp.z],
    [LAYOUT.fgd.x - 13, 12, LAYOUT.fgd.z],
    [LAYOUT.fgd.x + 13, 12, LAYOUT.fgd.z],
    [LAYOUT.fgd.x + 24, 12, LAYOUT.fgd.z - 12],
    [LAYOUT.fgd.x + 36, 20, LAYOUT.fgd.z - 26],
    [LAYOUT.stack.x - 8, 20, LAYOUT.stack.z + 2],
    [LAYOUT.stack.x, 20, LAYOUT.stack.z]
  ];
  addPipe(
    flueGasPath,
    1.0,
    M.pipeFlue,
    flueRoot,
    { arrows: true, arrowT: 0.5 }
  );

  // ===========================================================================
  // 条形煤场（东列）：三跨长条半圆拱顶煤棚，棚内堆煤
  // ===========================================================================
  // 北仑电厂这类海滨电厂用封闭条形煤场：一跨一条，长轴南北向（沿 Z 轴），
  // 顶部是压型钢板半圆拱，两端山墙敞开，煤堆沿棚内长轴堆放。

  const coalYardRoot = new THREE.Group();
  coalYardRoot.position.copy(LAYOUT.coalYard);
  plantRoot.add(coalYardRoot);

  const COAL_SHED = {
    count: 3,
    radius: 19,
    wall: 9,
    length: 250,
    spacing: 46
  };

  for (let i = 0; i < COAL_SHED.count; i += 1) {
    const shed = new THREE.Group();
    shed.position.x = (i - (COAL_SHED.count - 1) / 2) * COAL_SHED.spacing;
    coalYardRoot.add(shed);

    // 条形基础与两侧挡煤墙（拱脚就落在挡煤墙顶）
    addBox(shed, COAL_SHED.radius * 2 + 2.4, 1.2, COAL_SHED.length + 1.6, 0, 0.6, 0, M.coalShedTrim);
    [-1, 1].forEach((side) => {
      addBox(
        shed,
        1.2,
        COAL_SHED.wall,
        COAL_SHED.length,
        side * COAL_SHED.radius,
        COAL_SHED.wall / 2,
        0,
        M.coalShedTrim
      );
    });

    // 半圆拱顶：半个开口圆柱绕 X 轴转 -90°，轴线落到 Z 向，拱面朝上。
    const roof = new THREE.Mesh(
      new THREE.CylinderGeometry(
        COAL_SHED.radius,
        COAL_SHED.radius,
        COAL_SHED.length,
        28,
        1,
        true,
        -Math.PI / 2,
        Math.PI
      ),
      M.coalShed
    );
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = COAL_SHED.wall;
    roof.castShadow = true;
    roof.receiveShadow = true;
    shed.add(roof);

    // 横向拱肋：每 42 一榀，读起来是「煤棚」而不是一根光管子。
    for (let z = -COAL_SHED.length / 2 + 16; z <= COAL_SHED.length / 2 - 16; z += 42) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(COAL_SHED.radius + 0.24, 0.36, 5, 24, Math.PI),
        M.coalShedTrim
      );
      rib.position.set(0, COAL_SHED.wall, z);
      rib.castShadow = false;
      shed.add(rib);
    }

    // 两端山墙：矩形墙段 + 半圆封头；墙面上留一道深色取煤口。
    [-1, 1].forEach((side) => {
      const z = (side * COAL_SHED.length) / 2;
      addBox(
        shed,
        COAL_SHED.radius * 2,
        COAL_SHED.wall,
        0.9,
        0,
        COAL_SHED.wall / 2,
        z,
        M.coalShedTrim
      );
      addBox(shed, 15, 7, 0.5, 0, 3.5, z + side * 0.55, M.coalPile, { castShadow: false });
      const gable = new THREE.Mesh(
        new THREE.CircleGeometry(COAL_SHED.radius, 26, 0, Math.PI),
        M.coalShed
      );
      gable.position.set(0, COAL_SHED.wall, z + side * 0.06);
      gable.castShadow = false;
      shed.add(gable);
    });

    // 棚内煤堆：三棱柱沿 Z 堆放，脊线顶到拱腹以下。
    const pile = new THREE.Mesh(
      new THREE.CylinderGeometry(13.2, 13.2, COAL_SHED.length - 30, 3, 1, false),
      M.coalPile
    );
    pile.rotation.x = -Math.PI / 2;
    pile.position.y = 6.6;
    pile.castShadow = false;
    pile.receiveShadow = true;
    shed.add(pile);
  }

  // ===========================================================================
  // 500kV GIS 屋内配电装置（西列）：大型封闭式厂房
  // ===========================================================================
  // 屋内 GIS 就是把高压开关设备全部收进一栋封闭厂房，外面只剩进出线套管，
  // 所以这里做成一个体量完整、立面竖向分格的大矩形厂房，铁塔要在它外侧。

  const gisRoot = new THREE.Group();
  gisRoot.position.copy(LAYOUT.gis);
  plantRoot.add(gisRoot);

  const GIS_W = 170;
  const GIS_D = 92;
  const GIS_H = 40;
  const GIS_TOP = 2.2 + GIS_H;

  // 设备基础
  addBox(gisRoot, GIS_W + 12, 2.2, GIS_D + 12, 0, 1.1, 0, M.flueBoxDark);
  // 厂房主体
  addBox(gisRoot, GIS_W, GIS_H, GIS_D, 0, 2.2 + GIS_H / 2, 0, M.gisHall);
  // 深色屋面板：压住顶面高光，否则俯视时整栋房子过曝成一片白。
  addBox(gisRoot, GIS_W - 4, 1, GIS_D - 4, 0, GIS_TOP + 0.5, 0, M.flueInner, { castShadow: false });
  // 女儿墙（四边各一条，围住屋面板）
  [1, -1].forEach((side) => {
    addBox(gisRoot, GIS_W + 3, 2.6, 2, 0, GIS_TOP + 1.3, side * (GIS_D / 2 + 0.5), M.gisTrim);
    addBox(gisRoot, 2, 2.6, GIS_D + 3, side * (GIS_W / 2 + 0.5), GIS_TOP + 1.3, 0, M.gisTrim);
  });

  // 勒脚：底部一条深色基座，把厂房压在地面上。
  addBox(gisRoot, GIS_W + 2.4, 3.2, GIS_D + 2.4, 0, 3.8, 0, M.gisTrim);

  // 长边立面竖向壁柱，把 170 米的实体切出尺度感。
  for (let i = 0; i < 8; i += 1) {
    const x = -GIS_W / 2 + (i / 7) * GIS_W;
    [-1, 1].forEach((side) => {
      addBox(gisRoot, 3.6, GIS_H - 1, 1.6, x, 2.2 + (GIS_H - 1) / 2, side * (GIS_D / 2));
    });
  }

  // 两端检修大门
  [-40, 40].forEach((x) => {
    addBox(gisRoot, 14, 13, 1.6, x, 8.7, GIS_D / 2 + 0.6, M.gisTrim);
  });

  // 屋面通风器
  [-48, 0, 48].forEach((x) => {
    addCylinder(gisRoot, 3.4, 3.4, 3.6, x, GIS_TOP + 2.8, 0, M.gisTrim, { segments: 16 });
  });

  // ===========================================================================
  // 输电网：格构式铁塔与导线
  // ===========================================================================

  const gridRoot = new THREE.Group();
  plantRoot.add(gridRoot);

  function createTransmissionTower(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = Math.PI / 2;

    const steelBars = [];
    const insulatorBars = [];
    const baseHalf = 11.5;
    const waistY = 68;
    const waistHalf = 4;
    const topY = 100;
    const topHalf = 2.6;

    const cornersAt = (y, half) => [
      new THREE.Vector3(-half, y, -half),
      new THREE.Vector3(half, y, -half),
      new THREE.Vector3(half, y, half),
      new THREE.Vector3(-half, y, half)
    ];

    const baseCorners = cornersAt(0, baseHalf);
    const waistCorners = cornersAt(waistY, waistHalf);
    const topCorners = cornersAt(topY, topHalf);

    for (let i = 0; i < 4; i += 1) {
      steelBars.push({ a: baseCorners[i], b: waistCorners[i], radius: 0.32 });
      steelBars.push({ a: waistCorners[i], b: topCorners[i], radius: 0.22 });
    }

    const lowerLevels = [0, 15, 30, 45, 60, waistY];
    for (let level = 1; level < lowerLevels.length; level += 1) {
      const y = lowerLevels[level];
      const half = baseHalf + (waistHalf - baseHalf) * (y / waistY);
      const ring = cornersAt(y, half);
      for (let i = 0; i < 4; i += 1) {
        steelBars.push({ a: ring[i], b: ring[(i + 1) % 4], radius: 0.13 });
      }
    }
    for (let level = 0; level < lowerLevels.length - 1; level += 1) {
      const y0 = lowerLevels[level];
      const y1 = lowerLevels[level + 1];
      const h0 = baseHalf + (waistHalf - baseHalf) * (y0 / waistY);
      const h1 = baseHalf + (waistHalf - baseHalf) * (y1 / waistY);
      const lower = cornersAt(y0, h0);
      const upper = cornersAt(y1, h1);
      for (let i = 0; i < 4; i += 1) {
        steelBars.push({ a: lower[i], b: upper[(i + 1) % 4], radius: 0.105 });
      }
    }

    const upperLevels = [waistY, 84, topY];
    for (let level = 1; level < upperLevels.length; level += 1) {
      const y = upperLevels[level];
      const t = (y - waistY) / (topY - waistY);
      const half = waistHalf + (topHalf - waistHalf) * t;
      const ring = cornersAt(y, half);
      for (let i = 0; i < 4; i += 1) {
        steelBars.push({ a: ring[i], b: ring[(i + 1) % 4], radius: 0.12 });
      }
    }

    function addCrossArm(armY, armHalf) {
      steelBars.push({ a: new THREE.Vector3(-0.85, armY, -armHalf), b: new THREE.Vector3(-0.85, armY, armHalf), radius: 0.18 });
      steelBars.push({ a: new THREE.Vector3(0.85, armY, -armHalf), b: new THREE.Vector3(0.85, armY, armHalf), radius: 0.18 });
      steelBars.push({ a: new THREE.Vector3(-0.85, armY, -armHalf), b: new THREE.Vector3(0.85, armY, -armHalf), radius: 0.15 });
      steelBars.push({ a: new THREE.Vector3(-0.85, armY, armHalf), b: new THREE.Vector3(0.85, armY, armHalf), radius: 0.15 });
      [-armHalf, armHalf].forEach((armZ) => {
        steelBars.push({
          a: new THREE.Vector3(0, armY + 8, 0),
          b: new THREE.Vector3(0, armY, armZ),
          radius: 0.14
        });
        insulatorBars.push({
          a: new THREE.Vector3(0, armY - 0.25, armZ),
          b: new THREE.Vector3(0, armY - 6.1, armZ),
          radius: 0.27
        });
      });
    }

    const lowerArmY = 76;
    const lowerArmHalf = 20;
    const upperArmY = 89;
    const upperArmHalf = 14.5;
    addCrossArm(lowerArmY, lowerArmHalf);
    addCrossArm(upperArmY, upperArmHalf);

    addBarInstances(group, steelBars, M.steel);
    addBarInstances(group, insulatorBars, M.insulator);
    gridRoot.add(group);

    return {
      group,
      attachments: [
        new THREE.Vector3(x - lowerArmHalf, lowerArmY - 6.1, z),
        new THREE.Vector3(x + lowerArmHalf, lowerArmY - 6.1, z),
        new THREE.Vector3(x - upperArmHalf, upperArmY - 6.1, z),
        new THREE.Vector3(x + upperArmHalf, upperArmY - 6.1, z)
      ]
    };
  }

  const gridTowers = LAYOUT.gridZs.map((z) => (
    createTransmissionTower(LAYOUT.gridX, z)
  ));

  for (let span = 0; span < gridTowers.length - 1; span += 1) {
    for (let wire = 0; wire < 4; wire += 1) {
      const start = gridTowers[span].attachments[wire];
      const end = gridTowers[span + 1].attachments[wire];
      const sag = wire < 2 ? 9.5 : 7;
      const control = new THREE.Vector3(
        (start.x + end.x) * 0.5,
        start.y - sag * 2,
        (start.z + end.z) * 0.5
      );
      const curve = new THREE.QuadraticBezierCurve3(start, control, end);
      const wireMesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 30, 0.2, 5, false),
        M.conductor
      );
      wireMesh.castShadow = false;
      gridRoot.add(wireMesh);
    }
  }

  // ===========================================================================
  // 水汽循环（蓝色）
  // ===========================================================================

  const waterCycle = new THREE.Group();
  plantRoot.add(waterCycle);

  const B = LAYOUT.boiler;
  const boilerPortX = B.x + 18;
  const boilerFrontZ = B.z + 18;

  // 凝汽器热井 -> 给水泵 -> 省煤器进口。
  addPipe(
    [
      [LAYOUT.condenser.x - 16, 5, LAYOUT.condenser.z],
      [LAYOUT.condenser.x - 28, 5.5, LAYOUT.condenser.z + 2],
      [-14, 6, 107],
      [-2, 6, 102],
      [-22, 6, 102],
      [-68, 8, 82],
      [-100, 8, 25],
      [boilerPortX - 8, 8, boilerFrontZ + 2],
      [boilerPortX - 8, 8, boilerFrontZ + 2],
      [boilerPortX - 8, 118, boilerFrontZ + 2],
      [boilerPortX, 118, boilerFrontZ + 2],
      [boilerPortX, 118, B.z + 10]
    ],
    0.64,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 省煤器出口 -> 水冷壁下集箱（给水下降管）。
  addPipe(
    [
      [boilerPortX, 115, B.z + 10],
      [boilerPortX + 2, 115, B.z + 3],
      [boilerPortX + 2, 13, B.z + 3],
      [boilerPortX - 2, 13, B.z + 10]
    ],
    0.38,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.65 }
  );

  // 水冷壁上集箱 -> 过热器。
  addPipe(
    [
      [boilerPortX - 2, 92.6, B.z + 10],
      [boilerPortX + 2, 92.6, B.z + 3],
      [boilerPortX + 2, 98, B.z + 1]
    ],
    0.38,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 过热器出口 -> 超高压缸入口（主蒸汽）。
  addPipe(
    [
      [boilerPortX, 106, B.z + 2],
      [boilerPortX + 8, 118, B.z + 12],
      [-94, 132, 10],
      [-58, 132, 46],
      [-42, 96, 66],
      [-38, 43, 68],
      [-38, 25, LAYOUT.turbine.z]
    ],
    0.72,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.48 }
  );

  // 一次再热：超高压缸排汽回锅炉一级再热器（冷再热侧）。
  addPipe(
    [
      [-38, 23, LAYOUT.turbine.z + 12],
      [-44, 27, LAYOUT.turbine.z + 22],
      [-62, 43, LAYOUT.turbine.z + 22],
      [-84, 58, 66],
      [-102, 74, 26],
      [boilerPortX - 1, 83, B.z + 8]
    ],
    0.52,
    M.pipeWaterLight,
    waterCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 一级再热器出口 -> 高压缸入口。
  addPipe(
    [
      [boilerPortX, 91, B.z + 8],
      [boilerPortX + 4, 102, B.z + 16],
      [-92, 116, 22],
      [-58, 116, 54],
      [-20, 70, 68],
      [-12, 29, LAYOUT.turbine.z]
    ],
    0.62,
    M.pipeWaterLight,
    waterCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 二次再热：高压缸排汽回锅炉二级再热器（走机组南侧，避让一次再热管）。
  addPipe(
    [
      [-12, 21, LAYOUT.turbine.z - 10],
      [-18, 25, LAYOUT.turbine.z - 24],
      [-46, 34, 26],
      [-80, 52, 4],
      [-104, 66, -10],
      [boilerPortX - 1, 74, B.z - 14]
    ],
    0.52,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 二级再热器出口 -> 中压缸入口。
  addPipe(
    [
      [boilerPortX, 80, B.z - 14],
      [boilerPortX + 6, 90, B.z - 4],
      [-84, 100, 6],
      [-52, 104, 36],
      [-14, 84, 66],
      [10, 55, 74],
      [16, 29, LAYOUT.turbine.z + 6]
    ],
    0.62,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 中压缸 -> 低压缸 A / 低压缸 B：连通管从机组正上方跨过去。
  addPipe(
    [
      [16, 29, LAYOUT.turbine.z],
      [24, 33, LAYOUT.turbine.z],
      [48, 33, LAYOUT.turbine.z],
      [84, 33, LAYOUT.turbine.z],
      [84, 28, LAYOUT.turbine.z]
    ],
    0.62,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.5 }
  );
  addPipe(
    [
      [48, 33, LAYOUT.turbine.z],
      [48, 27.6, LAYOUT.turbine.z]
    ],
    0.5,
    M.pipeWater,
    waterCycle,
    { arrows: false }
  );

  // 低压缸 A / B 排汽 -> 凝汽器（四排汽最终都汇到这一条凝汽器）。
  addPipe(
    [
      [48, 4.6, LAYOUT.turbine.z + 18],
      [48, 6, LAYOUT.condenser.z - 10],
      [56, 9, LAYOUT.condenser.z - 3],
      [62, 12, LAYOUT.condenser.z]
    ],
    0.78,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.5 }
  );
  addPipe(
    [
      [84, 4.6, LAYOUT.turbine.z + 18],
      [84, 6, LAYOUT.condenser.z - 10],
      [76, 9, LAYOUT.condenser.z - 3],
      [70, 12, LAYOUT.condenser.z]
    ],
    0.78,
    M.pipeWater,
    waterCycle,
    { arrows: true, arrowT: 0.5 }
  );

  // ===========================================================================
  // 海水直流冷却（青色）：取水口 -> 循环水泵房 -> 凝汽器 -> 温排水口
  // ===========================================================================

  const coolingCycle = new THREE.Group();
  plantRoot.add(coolingCycle);
  const P = LAYOUT.pumpHouse;

  // 取水口（海侧，场景北缘）-> 循环水泵房
  addPipe(
    [
      [P.x - 14, 8, 520],
      [P.x - 14, 8, 420],
      [P.x - 14, 8, 330],
      [P.x - 14, 8, 262],
      [P.x - 14, 8, P.z + 18]
    ],
    0.6,
    M.pipeCooling,
    coolingCycle,
    { arrows: true, arrowT: 0.6 }
  );

  // 循环水泵房 -> 凝汽器管侧入口（走凝汽器西端水室）
  addPipe(
    [
      [P.x + 18, 6.5, P.z - 18],
      [P.x + 44, 7, P.z - 40],
      [-30, 8, 112],
      [10, 8, 110],
      [49, 8.2, LAYOUT.condenser.z]
    ],
    0.6,
    M.pipeCooling,
    coolingCycle,
    { arrows: true, arrowT: 0.62 }
  );

  // 凝汽器管侧出口 -> 温排水口（一路排回海侧，管线走到场景北缘）
  addPipe(
    [
      [LAYOUT.condenser.x + 17, 8.2, LAYOUT.condenser.z],
      [96, 8, 132],
      [102, 8, 170],
      [88, 8, 212],
      [56, 8, 252],
      [10, 8, 292],
      [-40, 8, 332],
      [-98, 8, 384],
      [-134, 8, 456],
      [P.x + 26, 8, 520]
    ],
    0.6,
    M.pipeCooling,
    coolingCycle,
    { arrows: true, arrowT: 0.55 }
  );

  // 取水口 / 排水口的构筑物：提示管线走到海边。
  addBox(coolingCycle, 20, 6, 20, P.x - 14, 3, 520, M.pumpCooling);
  addBox(coolingCycle, 20, 6, 20, P.x + 26, 3, 520, M.pumpCooling);

  // ===========================================================================
  // 能量流：化学能 -> 热能 -> 机械能 -> 电能
  // ===========================================================================

  const energyRoot = new THREE.Group();
  energyRoot.visible = false;
  scene.add(energyRoot);
  const pulseColors = [0xffe19a, 0xf6c85d, 0xf4ae32, 0xf5b948];

  // 能量流路径：化学能 -> 热能 -> 机械能 -> 电能。
  // 路由要点 1：蓝色主蒸汽/热再热管都在 x≈-36..19、y≈24..66、z≈64..76 一带落进汽轮机，
  //   所以能量线过了锅炉顶一直保持高位，到 x≈40（低压缸 A 上方）才几乎垂直下落，
  //   再沿机组正上方走到发电机——和蓝色蒸汽管在投影上也不交叉。
  // 路由要点 2：末端收在发电机上（五缸机组发电机已东移到 x=120），不再竖直拔高。
  const energyCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(LAYOUT.boiler.x, 38, LAYOUT.boiler.z),
    new THREE.Vector3(LAYOUT.boiler.x, 112, LAYOUT.boiler.z),
    new THREE.Vector3(LAYOUT.boiler.x + 8, 143, LAYOUT.boiler.z + 16),
    new THREE.Vector3(-70, 152, 40),
    new THREE.Vector3(-30, 146, 58),
    new THREE.Vector3(4, 128, 68),
    new THREE.Vector3(34, 100, 70),
    new THREE.Vector3(42, 48, 70),
    new THREE.Vector3(62, 39, 70),
    new THREE.Vector3(96, 39, 70),
    new THREE.Vector3(116, 43, 71)
  ], false, 'centripetal');

  const energyTube = new THREE.Mesh(
    new THREE.TubeGeometry(energyCurve, 180, 0.8, 8, false),
    M.energy
  );
  energyTube.renderOrder = 20;
  energyTube.frustumCulled = false;
  energyRoot.add(energyTube);

  const energyGlow = new THREE.Mesh(
    new THREE.TubeGeometry(energyCurve, 180, 2.3, 8, false),
    M.energyGlow
  );
  energyGlow.renderOrder = 19;
  energyGlow.frustumCulled = false;
  energyRoot.add(energyGlow);

  const energyArrows = [];
  [0.055, 0.17, 0.32, 0.47, 0.6, 0.74, 0.88, 0.965].forEach((t) => {
    const point = energyCurve.getPointAt(t);
    const tangent = energyCurve.getTangentAt(t).normalize();
    const cone = new THREE.Mesh(arrowGeometry, M.energy);
    cone.scale.set(2.0, 5.2, 2.0);
    cone.position.copy(point);
    cone.quaternion.setFromUnitVectors(UP, tangent);
    cone.renderOrder = 21;
    cone.frustumCulled = false;
    energyArrows.push(cone);
    energyRoot.add(cone);
  });

  const energyPulses = [];
  for (let i = 0; i < 4; i += 1) {
    const pulseMaterial = M.energy.clone();
    pulseMaterial.color.setHex(pulseColors[i % pulseColors.length]);
    const pulse = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 12, 8),
      pulseMaterial
    );
    pulse.renderOrder = 22;
    pulse.frustumCulled = false;
    energyPulses.push(pulse);
    energyRoot.add(pulse);
  }

  // ===========================================================================
  // 氛围粒子：冷却塔白色水蒸气 + 烟囱淡灰烟气
  // ===========================================================================
  // 方向性约束：烟气只从烟囱排出；冷却塔排的是水蒸气（白色，不是灰烟）。
  // 实现：Points + 程序化 CanvasTexture（不加载任何网络图片），每颗粒子有
  // 「出生 -> 上升扩散 -> 淡入淡出 -> 回收」的完整生命周期，用固定随机种子保证可复现。
  // 尺寸/透明度逐粒子控制，所以用极简 ShaderMaterial，不额外引入任何依赖。
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function random() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createSoftPuffTexture(seed) {
    const size = 128;
    const center = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
    gradient.addColorStop(0.32, 'rgba(255,255,255,0.58)');
    gradient.addColorStop(0.64, 'rgba(255,255,255,0.19)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    // 叠几团偏移的软圆，避免每颗粒子都是一模一样的完美同心圆。
    const random = mulberry32(seed);
    for (let i = 0; i < 10; i += 1) {
      const radius = size * (0.1 + random() * 0.16);
      const x = center + (random() - 0.5) * size * 0.44;
      const y = center + (random() - 0.5) * size * 0.44;
      const blob = ctx.createRadialGradient(x, y, 0, x, y, radius);
      blob.addColorStop(0, `rgba(255,255,255,${(0.05 + random() * 0.07).toFixed(3)})`);
      blob.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = blob;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  // gl_PointSize 的像素换算系数，随视口高度/fov 变化，resize 时更新。
  const plumePointScale = { value: 1 };
  const plumes = [];

  function createPlume(options) {
    const random = mulberry32(options.seed);
    const count = options.count;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

    const originX = new Float32Array(count);
    const originZ = new Float32Array(count);
    const radialX = new Float32Array(count);
    const radialZ = new Float32Array(count);
    const expand = new Float32Array(count);
    const rise = new Float32Array(count);
    const spread = new Float32Array(count);
    const drift = new Float32Array(count);
    const wobblePhase = new Float32Array(count);
    const life = new Float32Array(count);
    const age = new Float32Array(count);
    const sizeFrom = new Float32Array(count);
    const sizeTo = new Float32Array(count);
    const alphaMax = new Float32Array(count);

    function spawn(index, staggered) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * options.radius;
      originX[index] = options.origin.x + Math.cos(angle) * radius;
      originZ[index] = options.origin.z + Math.sin(angle) * radius;
      // 烟羽随高度向外张开的方向（每颗粒子固定一个径向，保证轨迹连续）。
      const outward = random() * Math.PI * 2;
      radialX[index] = Math.cos(outward);
      radialZ[index] = Math.sin(outward);
      expand[index] = options.expansion[0] + random() * (options.expansion[1] - options.expansion[0]);
      rise[index] = options.rise[0] + random() * (options.rise[1] - options.rise[0]);
      spread[index] = options.spread[0] + random() * (options.spread[1] - options.spread[0]);
      drift[index] = options.drift[0] + random() * (options.drift[1] - options.drift[0]);
      wobblePhase[index] = random() * Math.PI * 2;
      life[index] = options.life[0] + random() * (options.life[1] - options.life[0]);
      sizeFrom[index] = options.size[0] * (0.82 + random() * 0.36);
      sizeTo[index] = options.size[1] * (0.82 + random() * 0.36);
      alphaMax[index] = options.alpha * (0.72 + random() * 0.56);
      // 首帧就让烟羽已经成形，避免开场时从零开始冒烟。
      age[index] = staggered ? random() * life[index] : 0;
    }

    for (let i = 0; i < count; i += 1) spawn(i, true);

    const geometry = new THREE.BufferGeometry();
    const positionAttribute = new THREE.BufferAttribute(positions, 3);
    positionAttribute.setUsage(THREE.DynamicDrawUsage);
    const sizeAttribute = new THREE.BufferAttribute(sizes, 1);
    sizeAttribute.setUsage(THREE.DynamicDrawUsage);
    const alphaAttribute = new THREE.BufferAttribute(alphas, 1);
    alphaAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positionAttribute);
    geometry.setAttribute('aSize', sizeAttribute);
    geometry.setAttribute('aAlpha', alphaAttribute);

    // ShaderMaterial 的输出不经过 tone mapping / sRGB 编码，
    // 所以把颜色还原成 sRGB 浮点直接输出，才能和设定的灰度一致。
    const tint = new THREE.Color(options.color);
    if (typeof tint.convertLinearToSRGB === 'function') tint.convertLinearToSRGB();

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: createSoftPuffTexture(options.seed + 17) },
        uColor: { value: tint },
        uOpacity: { value: options.opacity },
        uScale: plumePointScale
      },
      vertexShader: [
        'attribute float aSize;',
        'attribute float aAlpha;',
        'uniform float uScale;',
        'varying float vAlpha;',
        'void main() {',
        '  vAlpha = aAlpha;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.0, 420.0);',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap;',
        'uniform vec3 uColor;',
        'uniform float uOpacity;',
        'varying float vAlpha;',
        'void main() {',
        '  float mask = texture2D(uMap, gl_PointCoord).a;',
        '  if (mask <= 0.004) discard;',
        '  gl_FragColor = vec4(uColor, mask * vAlpha * uOpacity);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 3;
    scene.add(points);

    const windX = options.wind[0];
    const windZ = options.wind[1];

    function update(delta, time) {
      for (let i = 0; i < count; i += 1) {
        age[i] += delta;
        if (age[i] >= life[i]) {
          spawn(i, false);
        }
        const t = Math.min(1, age[i] / life[i]);
        const travelled = drift[i] * age[i];
        const swell = expand[i] * Math.pow(t, 1.5);
        const sway = Math.sin(time * 0.55 + wobblePhase[i]) * spread[i] * t;

        positions[i * 3] = originX[i] + windX * travelled + sway + radialX[i] * swell;
        positions[i * 3 + 1] = options.origin.y + rise[i] * Math.pow(t, 0.85);
        positions[i * 3 + 2] = originZ[i] + windZ * travelled + sway * 0.6 + radialZ[i] * swell;

        sizes[i] = sizeFrom[i] + (sizeTo[i] - sizeFrom[i]) * t;
        const fadeIn = Math.min(1, t / 0.12);
        const fadeOut = 1 - Math.max(0, (t - 0.42) / 0.58);
        alphas[i] = Math.min(fadeIn, fadeOut) * alphaMax[i];
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.aSize.needsUpdate = true;
      geometry.attributes.aAlpha.needsUpdate = true;
    }

    const plume = { points, update };
    plumes.push(plume);
    return plume;
  }

  // 双管集束烟囱：两根排烟管各冒一股淡灰烟气（海水直冷没有冷却塔水汽了）。
  [-7, 7].forEach((offset, index) => {
    createPlume({
      seed: 9137 + index * 311,
      count: 64,
      origin: new THREE.Vector3(
        LAYOUT.stack.x + offset,
        STACK_TIP + 1.5,
        LAYOUT.stack.z
      ),
      radius: 3.4,
      rise: [30, 70],
      spread: [0.3, 1.2],
      drift: [1.8, 3.0],
      expansion: [2, 16],
      life: [6, 9],
      size: [5, 20],
      alpha: 0.14,
      opacity: 0.9,
      color: 0xb9c1c6,
      wind: [-0.82, -0.57]
    });
  });

  // ===========================================================================
  // 管线流动动画：沿真实管段路径移动的发光流段
  // ===========================================================================

  const flowGroup = new THREE.Group();
  scene.add(flowGroup);

  const flowMarkerGeometry = new THREE.SphereGeometry(1, 10, 8);
  const flowMarkerMaterials = new Map();
  const flowMarkers = [];

  flowPaths.forEach((path) => {
    const points = [];
    path.points.forEach((point) => {
      if (points.length === 0 || point.distanceTo(points[points.length - 1]) > 0.01) {
        points.push(point.clone());
      }
    });
    if (points.length < 2) return;

    const cumulative = [0];
    for (let i = 1; i < points.length; i += 1) {
      cumulative.push(cumulative[i - 1] + points[i].distanceTo(points[i - 1]));
    }
    const totalLength = cumulative[cumulative.length - 1];
    if (totalLength < 8) return;

    const count = Math.max(1, Math.min(4, Math.ceil(totalLength / 130)));
    let markerMaterial = flowMarkerMaterials.get(path.color);
    if (!markerMaterial) {
      // 暗场里光点用 0.55 透明度：满强度会在泛光下糊成一条白线，看不出管段走向。
      markerMaterial = new THREE.MeshBasicMaterial({
        color: path.color,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        toneMapped: false
      });
      flowMarkerMaterials.set(path.color, markerMaterial);
    }

    for (let index = 0; index < count; index += 1) {
      const marker = new THREE.Mesh(flowMarkerGeometry, markerMaterial);
      marker.scale.set(path.size * 0.55, path.size * 1.2, path.size * 0.55);
      marker.renderOrder = 5;
      marker.frustumCulled = false;
      flowGroup.add(marker);
      flowMarkers.push({
        mesh: marker,
        points,
        cumulative,
        totalLength,
        speed: path.speed,
        phase: index / count,
        baseSize: path.size
      });
    }
  });

  const flowSamplePosition = new THREE.Vector3();
  const flowSampleDirection = new THREE.Vector3();
  const flowSampleQuaternion = new THREE.Quaternion();

  function updateFlowMarkers(time) {
    flowMarkers.forEach((marker) => {
      let distance = (time * marker.speed + marker.phase * marker.totalLength) % marker.totalLength;
      let segment = 1;

      while (
        segment < marker.cumulative.length - 1
        && marker.cumulative[segment] < distance
      ) {
        segment += 1;
      }

      const start = marker.points[segment - 1];
      const end = marker.points[segment];
      const segmentStart = marker.cumulative[segment - 1];
      const segmentLength = Math.max(0.0001, marker.cumulative[segment] - segmentStart);
      const t = Math.min(1, Math.max(0, (distance - segmentStart) / segmentLength));

      flowSamplePosition.lerpVectors(start, end, t);
      flowSampleDirection.subVectors(end, start).normalize();
      marker.mesh.position.copy(flowSamplePosition);
      marker.mesh.quaternion.setFromUnitVectors(UP, flowSampleDirection);
      const pulse = 1 + Math.sin(time * 5.5 + marker.phase * 9) * 0.12;
      marker.mesh.scale.set(
        marker.baseSize * 0.55 * pulse,
        marker.baseSize * 1.2 * pulse,
        marker.baseSize * 0.55 * pulse
      );
    });
  }

  // ===========================================================================
  // 发 → 输 → 变 → 配 → 用：全链路扩展（变电站 / 工业厂房 / 城市街区 / 配电网）
  // ===========================================================================
  //
  // 选址：只往南侧空地长，既有设备（锅炉、汽机、GIS、煤场、铁塔…）一个都不动。
  //   输电铁塔列在 x=-470、z=-300…120，最南端那座塔（z=-300）就是「输」的尽头；
  //   从它往南接 4 回进线，落到 (x=-470, z=-405) 的降压变电站，再由变电站向西
  //   （画面左）配给工业厂房、向东（画面右）配给城市街区 ——
  //   发电 → 输电 → 变电 → 配电 → 用电，在沙盘上一字排开接通。
  //
  // 性能（硬要求）：楼宇 / 厂房绝对不逐个 Mesh 堆。
  //   · 楼体全部走 InstancedMesh：单位立方体 + 逐实例矩阵，几十栋楼 1 次绘制；
  //   · 发光边线用单位立方体的 EdgesGeometry，逐实例烘焙进**一条** LineSegments，
  //     所有线框也是 1 次绘制。
  //   于是「几十栋楼 + 全部青色/黄色线框」固定只占 2 个 draw call，不会拖帧。
  //   楼体材质刻意不用 transmission：那会让 three 每帧多渲染一遍整个场景，
  //   跟"防止平板卡顿"的要求正好相反。

  const DISTRICT = {
    substation: new THREE.Vector3(-470, 0, -405),
    factory: new THREE.Vector3(-790, 0, -392),
    city: new THREE.Vector3(-150, 0, -418)
  };

  const DISTRICT_THEME = {
    cityEdge: 0x5ad8ff,
    factoryEdge: 0xffc857,
    busbar: 0x9df1ff
  };

  const districtMaterials = {
    // 楼体：暗色半透明玻璃。depthWrite 保留，建筑之间才不会有"糊在一起"的叠加感。
    body: new THREE.MeshStandardMaterial({
      color: 0x0d1e30,
      roughness: 0.3,
      metalness: 0.6,
      envMapIntensity: 1.15,
      emissive: new THREE.Color(0x0a2740),
      emissiveIntensity: 0.62,
      transparent: true,
      opacity: 0.6,
      depthWrite: true,
      side: THREE.DoubleSide
    }),
    cityEdge: new THREE.LineBasicMaterial({
      color: DISTRICT_THEME.cityEdge,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      toneMapped: false,
      vertexColors: true
    }),
    factoryEdge: new THREE.LineBasicMaterial({
      color: DISTRICT_THEME.factoryEdge,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false,
      vertexColors: true
    }),
    beacon: new THREE.MeshBasicMaterial({
      color: 0xff5f3a,
      toneMapped: false
    }),
    // 母线：实体细杆（近景有体积感）
    busbar: new THREE.MeshBasicMaterial({
      color: 0xd6f8ff,
      toneMapped: false
    }),
    // 母线：更密的 1 px 发光细线（远景靠它撑"密集"的感觉）
    busThin: new THREE.LineBasicMaterial({
      color: 0x9df1ff,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      toneMapped: false
    }),
    // 主变方箱的发光边线：暗场里"箱体"全靠这条线立住体积
    tankEdge: new THREE.LineBasicMaterial({
      color: 0xbfefff,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      toneMapped: false
    }),
    // 主变箱体：比既有钢结构亮一档，否则在母线阵里会糊成一团黑
    transformerBody: new THREE.MeshStandardMaterial({
      color: 0x27333f,
      roughness: 0.38,
      metalness: 0.74,
      envMapIntensity: 1.05,
      emissive: new THREE.Color(0x0a1c2a),
      emissiveIntensity: 0.7
    }),
    siteOutline: new THREE.LineBasicMaterial({
      color: 0x2f9cc4,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      toneMapped: false
    }),
    hvGlow: new THREE.MeshBasicMaterial({
      color: 0x4fd2ff,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }),
    feederCity: new THREE.MeshBasicMaterial({
      color: 0x63e6ff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }),
    feederCityGlow: new THREE.MeshBasicMaterial({
      color: 0x1c7ea8,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }),
    feederFactory: new THREE.MeshBasicMaterial({
      color: 0xffcf6a,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }),
    feederFactoryGlow: new THREE.MeshBasicMaterial({
      color: 0xa86a12,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }),
    // 导线上的流动光点：两种颜色各共用一份材质，负荷联动时一起变暗
    feederCityPulse: new THREE.MeshBasicMaterial({
      color: 0x9df1ff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    }),
    feederFactoryPulse: new THREE.MeshBasicMaterial({
      color: 0xffe0a0,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    })
  };

  // ---------------------------------------------------------------------------
  // 区域材质的两套主题参数
  // ---------------------------------------------------------------------------
  // 这些材质是按暗场造的，所以「明亮」参数要显式给：楼体恢复成浅灰实墙、
  // 边线退回细钢笔画，场界与高压辉光压淡。
  registerThemePair(districtMaterials.body, {
    color: 0xa8b3bb,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.82,
    metalness: 0.05,
    envMapIntensity: 0.35,
    transparent: false,
    opacity: 1,
    depthWrite: true
  });
  registerThemePair(districtMaterials.cityEdge, {
    color: 0x7f8b96,
    opacity: 0.22
  });
  registerThemePair(districtMaterials.factoryEdge, {
    color: 0x8d8172,
    opacity: 0.24
  });
  registerThemePair(districtMaterials.siteOutline, {
    color: 0x8a97a2,
    opacity: 0.5
  });
  registerThemePair(districtMaterials.hvGlow, {
    color: 0x7fa8c4,
    opacity: 0.08
  });

  // 楼体材质：给「负荷联动」注入一份逐实例亮度 instanceLight。
  //   · 顶点阶段把实例属性带到片元；
  //   · 片元阶段同时压暗漫反射与自发光。
  // three 的着色器里确实有 <color_fragment> / <emissivemap_fragment> 两个 chunk，
  // 万一替换不中（升级 three），业务也只会退化成"整栋一起亮"，不会报错。
  districtMaterials.body.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float instanceLight;\nvarying float vLight;\n'
      + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\tvLight = instanceLight;'
      );
    shader.fragmentShader = 'varying float vLight;\n'
      + shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n\tdiffuseColor.rgb *= mix(0.42, 1.0, vLight);'
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vLight;'
        );
  };
  districtMaterials.body.customProgramCacheKey = () => 'district-body-instance-light';

  // ---------------------------------------------------------------------------
  // 批量几何工具
  // ---------------------------------------------------------------------------

  const unitBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
  // EdgesGeometry 只对「单位立方体」算一次；之后每栋楼的线框都是它逐实例变换出来的。
  const unitBoxEdgePositions = new THREE.EdgesGeometry(unitBoxGeometry).attributes.position;

  const batchMatrix = new THREE.Matrix4();
  const batchQuaternion = new THREE.Quaternion();
  const batchPosition = new THREE.Vector3();
  const batchScale = new THREE.Vector3();
  const batchVertex = new THREE.Vector3();

  // 一批方箱 → 1 个 InstancedMesh；给了 edgeMaterial 再烘焙出 1 条边线。
  // boxes: [{ x, z, w, h, d, y?, ry? }]，y 是底面高度，默认贴地。
  // options.lit：为每个实例挂一份「亮度」数据（楼宇 / 厂房的负荷联动灯光用）：
  //   · 楼体几何克隆一份并挂 instanceLight 属性，经 onBeforeCompile 作用到自发光；
  //   · 边线几何挂一份 color 顶点属性，亮时白、暗时接近黑，直接压掉那栋楼的线框。
  function addInstancedBoxes(parent, boxes, body, edgeMaterial, options) {
    const opts = options || {};
    const lit = opts.lit === true;
    const geometry = lit ? unitBoxGeometry.clone() : unitBoxGeometry;
    const mesh = new THREE.InstancedMesh(geometry, body, boxes.length);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;

    const edgeCount = unitBoxEdgePositions.count;
    const positions = edgeMaterial ? new Float32Array(boxes.length * edgeCount * 3) : null;
    let cursor = 0;

    boxes.forEach((box, index) => {
      batchPosition.set(box.x, (box.y || 0) + box.h / 2, box.z);
      batchQuaternion.setFromAxisAngle(UP, box.ry || 0);
      batchScale.set(box.w, box.h, box.d);
      batchMatrix.compose(batchPosition, batchQuaternion, batchScale);
      mesh.setMatrixAt(index, batchMatrix);

      if (!positions) return;
      for (let v = 0; v < edgeCount; v += 1) {
        batchVertex.fromBufferAttribute(unitBoxEdgePositions, v).applyMatrix4(batchMatrix);
        positions[cursor] = batchVertex.x;
        positions[cursor + 1] = batchVertex.y;
        positions[cursor + 2] = batchVertex.z;
        cursor += 3;
      }
    });

    mesh.instanceMatrix.needsUpdate = true;

    let lightAttribute = null;
    if (lit) {
      const lights = new Float32Array(boxes.length).fill(1);
      lightAttribute = new THREE.InstancedBufferAttribute(lights, 1);
      geometry.setAttribute('instanceLight', lightAttribute);
      // instanceColor 走 three 内置的 USE_INSTANCING_COLOR，乘在漫反射上。
      const instanceColors = new Float32Array(boxes.length * 3).fill(1);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(instanceColors, 3);
    }

    parent.add(mesh);

    if (!positions) return { body: mesh, edges: null, lights: lightAttribute, edgeColors: null };

    const geometryEdges = new THREE.BufferGeometry();
    geometryEdges.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    let edgeColors = null;
    if (lit) {
      const colors = new Float32Array(boxes.length * edgeCount * 3).fill(1);
      edgeColors = new THREE.BufferAttribute(colors, 3);
      geometryEdges.setAttribute('color', edgeColors);
    }

    const edges = new THREE.LineSegments(geometryEdges, edgeMaterial);
    edges.frustumCulled = false;
    edges.renderOrder = 11;
    parent.add(edges);
    return { body: mesh, edges, lights: lightAttribute, edgeColors };
  }

  // 一堆线段 → 1 条 LineSegments（围栏、母线细线、导线都用它）
  function addLineBatch(parent, segments, material, renderOrder) {
    const positions = new Float32Array(segments.length * 6);
    let cursor = 0;
    segments.forEach((segment) => {
      const from = segment[0];
      const to = segment[1];
      positions[cursor] = from.x;
      positions[cursor + 1] = from.y;
      positions[cursor + 2] = from.z;
      positions[cursor + 3] = to.x;
      positions[cursor + 4] = to.y;
      positions[cursor + 5] = to.z;
      cursor += 6;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(geometry, material);
    lines.frustumCulled = false;
    lines.renderOrder = renderOrder === undefined ? 9 : renderOrder;
    parent.add(lines);
    return lines;
  }

  // 贴地矩形轮廓（4 段）
  function rectLoop(y, halfX, halfZ) {
    const corners = [
      new THREE.Vector3(-halfX, y, -halfZ),
      new THREE.Vector3(halfX, y, -halfZ),
      new THREE.Vector3(halfX, y, halfZ),
      new THREE.Vector3(-halfX, y, halfZ)
    ];
    return corners.map((corner, index) => [corner, corners[(index + 1) % 4]]);
  }

  // ---------------------------------------------------------------------------
  // 1) 降压变电站：大型方箱（主变）+ 密集发光细线（母线）
  // ---------------------------------------------------------------------------

  const SUB = DISTRICT.substation;
  const SUB_HALF_X = 104;
  const SUB_HALF_Z = 74;

  const substationRoot = new THREE.Group();
  substationRoot.position.copy(SUB);
  plantRoot.add(substationRoot);

  addSiteRect(SUB_HALF_X * 2, SUB_HALF_Z * 2, SUB.x, SUB.z);

  // 站区地块轮廓：贴地一圈 + 四角竖杆，像一块被框住的沙盘地块
  addLineBatch(
    substationRoot,
    rectLoop(0.4, SUB_HALF_X - 4, SUB_HALF_Z - 4).concat(
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((side) => [
        new THREE.Vector3(side[0] * (SUB_HALF_X - 4), 0.4, side[1] * (SUB_HALF_Z - 4)),
        new THREE.Vector3(side[0] * (SUB_HALF_X - 4), 7.5, side[1] * (SUB_HALF_Z - 4))
      ])
    ),
    districtMaterials.siteOutline,
    8
  );

  const transformerSpots = [
    { x: -50, z: 14 },
    { x: 50, z: 14 },
    { x: -50, z: -46 },
    { x: 50, z: -46 }
  ];

  const radiatorPanels = [];
  const transformerTanks = [];
  const insulatorBars = [];
  const busBars = [];

  const TANK_BASE = 2.6;
  const TANK_HEIGHT = 22;
  const TANK_TOP = TANK_BASE + TANK_HEIGHT;
  const BUS_Y = 34;
  const BUS_X_OFFSETS = [-12, 0, 12];

  transformerSpots.forEach((spot) => {
    const unit = new THREE.Group();
    unit.position.set(spot.x, 0, spot.z);
    substationRoot.add(unit);

    // 基础油池 + 顶盖 + 油枕
    addBox(unit, 50, TANK_BASE, 34, 0, TANK_BASE / 2, 0, M.flueBoxDark);
    addBox(unit, 39.6, 1.4, 27.6, 0, TANK_TOP + 0.7, 0, M.gisTrim);
    addCylinder(unit, 3.2, 3.2, 28, 0, TANK_TOP + 5.4, -7, M.gisTrim, { segments: 16, axis: 'x' });

    // 油箱本体：4 台统一进一个 InstancedMesh，并描一圈发光边线，
    // 「大型方箱」在暗场里才立得起来。
    transformerTanks.push({
      x: spot.x,
      z: spot.z,
      y: TANK_BASE,
      w: 38,
      h: TANK_HEIGHT,
      d: 26
    });

    // 散热器片：两侧各 9 片，全部进同一个 InstancedMesh
    for (let i = 0; i < 9; i += 1) {
      const z = -11.6 + i * 2.9;
      [-1, 1].forEach((side) => {
        radiatorPanels.push({
          x: spot.x + side * 22.4,
          z: spot.z + z,
          y: 3.4,
          w: 2,
          h: 13,
          d: 16
        });
      });
    }

    // 高压套管：每台 3 支，顶到母线高度
    BUS_X_OFFSETS.forEach((bx) => {
      insulatorBars.push({
        a: new THREE.Vector3(spot.x + bx, TANK_TOP + 1.4, spot.z),
        b: new THREE.Vector3(spot.x + bx, BUS_Y, spot.z),
        radius: 0.72
      });

      // 高压母线：每支套管正上方一根，沿 Z 向贯通到进线龙门架
      busBars.push({
        a: new THREE.Vector3(spot.x + bx, BUS_Y, spot.z + 50),
        b: new THREE.Vector3(spot.x + bx, BUS_Y, spot.z - 12),
        radius: 0.5
      });
    });

    // 低压侧母线：往南引出到出线构架
    busBars.push({
      a: new THREE.Vector3(spot.x, 24, spot.z - 18),
      b: new THREE.Vector3(spot.x, 24, -72),
      radius: 0.44
    });
    busBars.push({
      a: new THREE.Vector3(spot.x, 24, spot.z - 18),
      b: new THREE.Vector3(spot.x, 24, spot.z + 12),
      radius: 0.32
    });
  });

  // 进线龙门架（北侧 z=64）：两榀钢构 + 横梁 + 悬式绝缘子串
  const gantryZ = 64;
  const gantryTop = 42;
  const subSteelBars = [];
  [-62, 62].forEach((x) => {
    subSteelBars.push({
      a: new THREE.Vector3(x, 0, gantryZ),
      b: new THREE.Vector3(x, gantryTop, gantryZ),
      radius: 0.7
    });
    subSteelBars.push({
      a: new THREE.Vector3(x, 0, gantryZ - 9),
      b: new THREE.Vector3(x, 30, gantryZ),
      radius: 0.45
    });
    subSteelBars.push({
      a: new THREE.Vector3(x, 0, gantryZ + 9),
      b: new THREE.Vector3(x, 30, gantryZ),
      radius: 0.45
    });
  });
  subSteelBars.push({
    a: new THREE.Vector3(-62, gantryTop, gantryZ),
    b: new THREE.Vector3(62, gantryTop, gantryZ),
    radius: 0.62
  });

  // 出线构架（南侧 z=-78）：城市 / 工厂两回出线的出发点
  const outletZ = -78;
  [[-62], [62]].forEach((entry) => {
    const x = entry[0];
    subSteelBars.push({
      a: new THREE.Vector3(x, 0, outletZ),
      b: new THREE.Vector3(x, 26, outletZ),
      radius: 0.66
    });
    subSteelBars.push({
      a: new THREE.Vector3(x, 26, outletZ - 2),
      b: new THREE.Vector3(x, 26, outletZ + 22),
      radius: 0.42
    });
  });

  // 绝缘子串：进线横梁 → 母线高度
  [-62, -50, -38, 38, 50, 62].forEach((x) => {
    insulatorBars.push({
      a: new THREE.Vector3(x, gantryTop, gantryZ),
      b: new THREE.Vector3(x, BUS_Y, gantryZ),
      radius: 0.46
    });
  });

  // 主变之间 / 母线之间的细导线：靠 1 px 线段撑出「密集发光细线」的质感
  const busThinSegments = [];
  [BUS_Y, BUS_Y - 2.4].forEach((y) => {
    [-62, -38, 38, 62].forEach((x) => {
      busThinSegments.push([
        new THREE.Vector3(x, y, 58),
        new THREE.Vector3(x, y, -2)
      ]);
    });
  });
  for (let i = 0; i < 13; i += 1) {
    const z = 56 - i * 5;
    busThinSegments.push([
      new THREE.Vector3(-64, BUS_Y, z),
      new THREE.Vector3(-32, BUS_Y, z)
    ]);
    busThinSegments.push([
      new THREE.Vector3(32, BUS_Y, z),
      new THREE.Vector3(64, BUS_Y, z)
    ]);
    // 母线之间的斜拉细线，密一点才有「母线阵」的味道
    busThinSegments.push([
      new THREE.Vector3(-64, BUS_Y - 2.2, z),
      new THREE.Vector3(-32, BUS_Y - 2.2, z + 2.5)
    ]);
    busThinSegments.push([
      new THREE.Vector3(32, BUS_Y - 2.2, z),
      new THREE.Vector3(64, BUS_Y - 2.2, z + 2.5)
    ]);
  }
  // 出线侧：往南的六根跳线
  [-62, -50, -38, 38, 50, 62].forEach((x) => {
    busThinSegments.push([
      new THREE.Vector3(x, 24, -18),
      new THREE.Vector3(x, 24, -76)
    ]);
  });

  // 控制楼 + 断路器小室
  addBox(substationRoot, 30, 11, 18, -78, 5.5, -58, M.gisHall);
  addBox(substationRoot, 30.6, 1.2, 18.6, -78, 11.4, -58, M.gisTrim, { castShadow: false });
  [-20, 0, 20].forEach((x) => {
    addBox(substationRoot, 7, 9, 7, x, 4.5, 56, M.steel);
  });

  addBarInstances(substationRoot, subSteelBars, M.steel);
  addBarInstances(substationRoot, insulatorBars, M.insulator);
  addBarInstances(substationRoot, busBars, districtMaterials.busbar);
  addLineBatch(substationRoot, busThinSegments, districtMaterials.busThin, 12);
  addInstancedBoxes(substationRoot, radiatorPanels, M.gisTrim, null);
  addInstancedBoxes(substationRoot, transformerTanks, districtMaterials.transformerBody, districtMaterials.tankEdge);

  // 输电 → 变电：铁塔末端 4 回 500kV 进线，从塔头斜拉进变电站龙门架
  const towerAttachments = [
    new THREE.Vector3(LAYOUT.gridX - 20, 69.9, -300),
    new THREE.Vector3(LAYOUT.gridX + 20, 69.9, -300),
    new THREE.Vector3(LAYOUT.gridX - 14.5, 82.9, -300),
    new THREE.Vector3(LAYOUT.gridX + 14.5, 82.9, -300)
  ];
  const gantryAttachments = [
    new THREE.Vector3(SUB.x - 62, BUS_Y, SUB.z + gantryZ),
    new THREE.Vector3(SUB.x - 38, BUS_Y, SUB.z + gantryZ),
    new THREE.Vector3(SUB.x + 38, BUS_Y, SUB.z + gantryZ),
    new THREE.Vector3(SUB.x + 62, BUS_Y, SUB.z + gantryZ)
  ];

  // 注意：curve 的点是世界坐标，所以这两个 mesh 必须挂在 plantRoot（原点）下。
  // 早先误挂在 substationRoot（本身在 (-470,0,-405)）下，整组进线被平移到厂区西南角的
  // 空地上，全景图里看起来就是一个漂在半空的青色"帆船"线框 —— 就是被删掉的那东西。
  const hvWireRoot = new THREE.Group();
  plantRoot.add(hvWireRoot);

  towerAttachments.forEach((from, index) => {
    const to = gantryAttachments[index];
    const control = from.clone().lerp(to, 0.5);
    control.y -= 16;
    const curve = new THREE.QuadraticBezierCurve3(from, control, to);

    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 24, 0.55, 5, false),
      M.conductor
    );
    wire.castShadow = false;
    hvWireRoot.add(wire);

    const glow = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 24, 2.2, 5, false),
      districtMaterials.hvGlow
    );
    glow.renderOrder = 12;
    hvWireRoot.add(glow);
  });

  // ---------------------------------------------------------------------------
  // 2) 用电端 · 工业厂房：几个扁平的大长方体 + 高耸排气烟囱
  // ---------------------------------------------------------------------------

  const FACTORY = DISTRICT.factory;
  const FACTORY_HALF_X = 116;
  const FACTORY_HALF_Z = 95;

  const factoryRoot = new THREE.Group();
  factoryRoot.position.copy(FACTORY);
  plantRoot.add(factoryRoot);

  addSiteRect(FACTORY_HALF_X * 2, FACTORY_HALF_Z * 2, FACTORY.x, FACTORY.z);
  addLineBatch(factoryRoot, rectLoop(0.35, FACTORY_HALF_X - 4, FACTORY_HALF_Z - 4), districtMaterials.siteOutline, 8);

  // 扁平厂房：三排大长方体，中间留厂区道路；黄色发光线框
  const factoryBodies = [
    { x: -56, z: 44, w: 104, h: 22, d: 46 },
    { x: 56, z: 40, w: 88, h: 17, d: 40 },
    { x: -6, z: -4, w: 176, h: 20, d: 36 },
    { x: -52, z: -56, w: 96, h: 15, d: 34 },
    { x: 58, z: -58, w: 82, h: 19, d: 36 },
    { x: 104, z: 62, w: 26, h: 12, d: 24 }
  ];
  const factoryBatch = addInstancedBoxes(
    factoryRoot,
    factoryBodies,
    districtMaterials.body,
    districtMaterials.factoryEdge,
    { lit: true }
  );

  // 高耸排气烟囱：锥形筒，统一进一个 InstancedMesh
  const factoryChimneys = [
    { x: 108, z: 18, r: 5.2, h: 88 },
    { x: 108, z: -16, r: 4.4, h: 72 },
    { x: -112, z: -18, r: 4.8, h: 96 },
    { x: -112, z: 16, r: 4.0, h: 66 },
    { x: 26, z: 72, r: 3.6, h: 58 },
    { x: -32, z: 74, r: 3.2, h: 50 }
  ];

  const chimneyGeometry = new THREE.CylinderGeometry(0.62, 1, 1, 14, 1, false);
  const chimneyMesh = new THREE.InstancedMesh(
    chimneyGeometry,
    M.chimney,
    factoryChimneys.length
  );
  chimneyMesh.castShadow = true;
  chimneyMesh.receiveShadow = true;
  chimneyMesh.frustumCulled = false;

  const beaconGeometry = new THREE.SphereGeometry(1.5, 8, 6);
  const beaconMesh = new THREE.InstancedMesh(
    beaconGeometry,
    districtMaterials.beacon,
    factoryChimneys.length
  );
  beaconMesh.frustumCulled = false;
  beaconMesh.renderOrder = 12;

  factoryChimneys.forEach((chimney, index) => {
    batchPosition.set(chimney.x, chimney.h / 2, chimney.z);
    batchQuaternion.identity();
    batchScale.set(chimney.r, chimney.h, chimney.r);
    batchMatrix.compose(batchPosition, batchQuaternion, batchScale);
    chimneyMesh.setMatrixAt(index, batchMatrix);

    batchPosition.set(chimney.x, chimney.h + 1.4, chimney.z);
    batchScale.set(1, 1, 1);
    batchMatrix.compose(batchPosition, batchQuaternion, batchScale);
    beaconMesh.setMatrixAt(index, batchMatrix);
  });
  chimneyMesh.instanceMatrix.needsUpdate = true;
  beaconMesh.instanceMatrix.needsUpdate = true;
  factoryRoot.add(chimneyMesh);
  factoryRoot.add(beaconMesh);

  // ---------------------------------------------------------------------------
  // 3) 用电端 · 城市街区：高低错落的楼宇群（InstancedMesh 一批生成）
  // ---------------------------------------------------------------------------

  const CITY = DISTRICT.city;
  const CITY_HALF_X = 126;
  const CITY_HALF_Z = 98;

  const cityRoot = new THREE.Group();
  cityRoot.position.copy(CITY);
  plantRoot.add(cityRoot);

  addSiteRect(CITY_HALF_X * 2, CITY_HALF_Z * 2, CITY.x, CITY.z);
  addLineBatch(cityRoot, rectLoop(0.35, CITY_HALF_X - 4, CITY_HALF_Z - 4), districtMaterials.siteOutline, 8);

  const cityRandom = mulberry32(20260214);
  const cityBodies = [];
  const CITY_COLS = 8;
  const CITY_ROWS = 5;
  const CITY_STEP_X = 30;
  const CITY_STEP_Z = 38;
  // 几块留空做广场，城市才不会像一堵实墙；两块做地标塔楼。
  const cityPlazas = { '2-3': true, '1-4': true };
  const cityLandmarks = { '2-4': 62, '1-2': 56 };

  for (let row = 0; row < CITY_ROWS; row += 1) {
    for (let col = 0; col < CITY_COLS; col += 1) {
      const key = row + '-' + col;
      if (cityPlazas[key]) continue;

      const gridX = (col - (CITY_COLS - 1) / 2) * CITY_STEP_X;
      const gridZ = (row - (CITY_ROWS - 1) / 2) * CITY_STEP_Z;
      // 到城市中心的归一化距离：中心高、外围矮，天际线才有起伏
      const dist = Math.hypot(gridX / 108, gridZ / 80);
      const core = Math.max(0, 1 - dist);
      const landmarkHeight = cityLandmarks[key] || 0;
      const height = landmarkHeight
        || Math.round(9 + core * 34 * (0.5 + cityRandom() * 0.5) + cityRandom() * 9);

      cityBodies.push({
        x: gridX + (cityRandom() - 0.5) * 5,
        z: gridZ + (cityRandom() - 0.5) * 6,
        w: 12 + cityRandom() * 9,
        h: Math.max(8, Math.min(52, height)),
        d: 12 + cityRandom() * 10,
        ry: (cityRandom() - 0.5) * 0.16,
        col,
        row
      });
    }
  }

  const cityBatch = addInstancedBoxes(
    cityRoot,
    cityBodies,
    districtMaterials.body,
    districtMaterials.cityEdge,
    { lit: true }
  );

  // ---------------------------------------------------------------------------
  // 负荷联动灯光：每栋楼随机一个「熄灯阈值」
  // ---------------------------------------------------------------------------
  // 负荷 100% 时阈值全都低于 1，所有楼全亮；负荷降到 50% 时只留下阈值 < 0.5 的那几栋。
  // 楼层越高越"重要"（地标塔楼），阈值被压低，低负荷时优先保住它们 —— 城市的夜空
  // 才会像真的限电，而不是整片一起暗。

  const loadLightRandom = mulberry32(9152026);

  function buildLightPlan(count, tallBodies, minCut, maxCut) {
    const plan = [];
    for (let i = 0; i < count; i += 1) {
      let cutoff = minCut + loadLightRandom() * (maxCut - minCut);
      const body = tallBodies[i];
      if (body && (body.h >= 38 || body.landmark)) cutoff = Math.min(cutoff, 0.26);
      plan.push({
        cutoff,
        light: 1,
        seed: loadLightRandom()
      });
    }
    return plan;
  }

  // 城市楼多，阈值铺得开一些：50% 负荷时大约只剩三分之一亮着；
  // 厂房只有 6 栋，阈值收窄，低负荷时仍留两三栋在运转。
  const cityLightPlan = buildLightPlan(cityBodies.length, cityBodies, 0.3, 0.92);
  const factoryLightPlan = buildLightPlan(factoryBodies.length, factoryBodies, 0.24, 0.8);

  // 亮 / 暗两档颜色（instanceColor 乘在漫反射上；边线顶点色乘在发光色上）
  const BODY_LIT = new THREE.Color(0xffffff);
  const BODY_DIM = new THREE.Color(0x333d4a);
  const EDGE_LIT = new THREE.Color(0xffffff);
  const EDGE_DIM = new THREE.Color(0x141d28);
  const tempColor = new THREE.Color();

  function applyBuildingLights(batch, plan, loadFraction) {
    if (!batch || !batch.lights) return;
    const lights = batch.lights.array;
    const bodyColors = batch.body.instanceColor.array;
    const edgeColors = batch.edgeColors ? batch.edgeColors.array : null;

    for (let i = 0; i < plan.length; i += 1) {
      const entry = plan[i];
      // 阈值附近 0.08 的宽度做一次平滑过渡，滑动负荷时不会"啪"地一下全灭
      const t = THREE.MathUtils.smoothstep(loadFraction, entry.cutoff - 0.05, entry.cutoff + 0.03);
      entry.light = t;
      lights[i] = t;

      tempColor.copy(BODY_DIM).lerp(BODY_LIT, t);
      bodyColors[i * 3] = tempColor.r;
      bodyColors[i * 3 + 1] = tempColor.g;
      bodyColors[i * 3 + 2] = tempColor.b;

      if (!edgeColors) continue;
      tempColor.copy(EDGE_DIM).lerp(EDGE_LIT, t);
      const base = i * 24 * 3;
      for (let v = 0; v < 24; v += 1) {
        edgeColors[base + v * 3] = tempColor.r;
        edgeColors[base + v * 3 + 1] = tempColor.g;
        edgeColors[base + v * 3 + 2] = tempColor.b;
      }
    }

    batch.lights.needsUpdate = true;
    batch.body.instanceColor.needsUpdate = true;
    if (batch.edgeColors) batch.edgeColors.needsUpdate = true;
  }

  // 电网侧的整体亮度（母线 / 导线 / 航空障碍灯）也跟着负荷走
  const gridLampMaterials = {
    busbarLit: new THREE.Color(0xd6f8ff),
    busbarDim: new THREE.Color(0x5c7484),
    beaconLit: new THREE.Color(0xff5f3a),
    beaconDim: new THREE.Color(0x66220f),
    feederCityLit: 0.95,
    feederFactoryLit: 0.95,
    // 主题系数：赛博模式自发光全开，明亮实景里几乎不留自发光
    emissiveScale: 1
  };

  // 两套主题下的亮 / 暗配色。
  // 明亮实景里「通电」用更深的钢色表达，「断电」反而变浅 —— 白天没有灯可亮，
  // 于是用楼体明度来表达「熄灯」，负荷联动的判断条件一个字都没改。
  const GRID_THEME_PALETTE = {
    light: {
      busbarLit: 0x46525e,
      busbarDim: 0x9ca7b0,
      beaconLit: 0xd8442a,
      beaconDim: 0xbfb0aa,
      bodyDim: 0xb0b8bf,
      edgeDim: 0x5b656e,
      emissiveScale: 0.06
    },
    cyber: {
      busbarLit: 0xd6f8ff,
      busbarDim: 0x5c7484,
      beaconLit: 0xff5f3a,
      beaconDim: 0x66220f,
      bodyDim: 0x333d4a,
      edgeDim: 0x141d28,
      emissiveScale: 1
    }
  };

  // 主题切换时一次性把负荷联动用的配色对齐到目标主题。
  // 这里不做逐帧插值：过渡期间每帧重算 40 栋楼的实例色没有必要，也有卡顿风险。
  function applyGridThemePalette(t) {
    const from = GRID_THEME_PALETTE.light;
    const to = GRID_THEME_PALETTE.cyber;
    mixColorInto(gridLampMaterials.busbarLit, from.busbarLit, to.busbarLit, t);
    mixColorInto(gridLampMaterials.busbarDim, from.busbarDim, to.busbarDim, t);
    mixColorInto(gridLampMaterials.beaconLit, from.beaconLit, to.beaconLit, t);
    mixColorInto(gridLampMaterials.beaconDim, from.beaconDim, to.beaconDim, t);
    mixColorInto(BODY_DIM, from.bodyDim, to.bodyDim, t);
    mixColorInto(EDGE_DIM, from.edgeDim, to.edgeDim, t);
    gridLampMaterials.emissiveScale = themeMix(from.emissiveScale, to.emissiveScale, t);

    // 主变箱体：明亮模式恢复浅灰钢，赛博模式回到深蓝发光箱体
    const transformerBody = districtMaterials.transformerBody;
    mixColorInto(transformerBody.color, 0x8f99a2, 0x27333f, t);
    transformerBody.needsUpdate = true;
  }

  function applyGridLoad(loadFraction) {
    const lamp = 0.42 + 0.58 * loadFraction;

    applyBuildingLights(cityBatch, cityLightPlan, loadFraction);
    applyBuildingLights(factoryBatch, factoryLightPlan, loadFraction);

    districtMaterials.busbar.color.copy(gridLampMaterials.busbarDim).lerp(gridLampMaterials.busbarLit, lamp);
    districtMaterials.busThin.color.copy(gridLampMaterials.busbarDim).lerp(gridLampMaterials.busbarLit, lamp);
    districtMaterials.tankEdge.color.copy(gridLampMaterials.busbarDim).lerp(gridLampMaterials.busbarLit, lamp);

    districtMaterials.beacon.color.copy(gridLampMaterials.beaconDim).lerp(gridLampMaterials.beaconLit, lamp);

    districtMaterials.feederCity.opacity = 0.35 + 0.6 * loadFraction;
    districtMaterials.feederFactory.opacity = 0.35 + 0.6 * loadFraction;
    districtMaterials.feederCityGlow.opacity = 0.08 + 0.18 * loadFraction;
    districtMaterials.feederFactoryGlow.opacity = 0.08 + 0.18 * loadFraction;
    districtMaterials.feederCityPulse.opacity = 0.3 + 0.55 * loadFraction;
    districtMaterials.feederFactoryPulse.opacity = 0.3 + 0.55 * loadFraction;

    // 主变的箱体本身也跟着电网"通电程度"亮一点 / 暗一点
    districtMaterials.transformerBody.emissiveIntensity =
      (0.35 + 0.45 * loadFraction) * gridLampMaterials.emissiveScale;
    districtMaterials.transformerBody.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------
  // 4) 配电网络：变电站 → 工业厂房 / 城市街区 的发光导线
  // ---------------------------------------------------------------------------

  const feederRoot = new THREE.Group();
  plantRoot.add(feederRoot);

  const feederPulses = [];
  const feederPulseGeometry = new THREE.SphereGeometry(1.15, 8, 6);

  // 每条导线都必须落在建筑本体上：按世界坐标取「朝向变电站那一面 + 屋面」，
  // 末端再挂一个小接线箱、沿墙引一条引下线，所以不会再有悬在半空的线头。
  const feederRoutes = [
    { from: [-532, 25, -465], side: 'factory', body: 1 },
    { from: [-532, 25, -475], side: 'factory', body: 4 },
    { from: [-532, 25, -485], side: 'factory', body: 2 },
    { from: [-408, 25, -485], side: 'city', col: 0, row: 1 },
    { from: [-408, 25, -475], side: 'city', col: 0, row: 2 },
    { from: [-408, 25, -465], side: 'city', col: 0, row: 4 }
  ];

  function resolveFeederTarget(route) {
    if (route.side === 'factory') {
      const body = factoryBodies[route.body];
      return {
        body,
        // 厂房在变电站西侧：导线从东侧过来，落在东立面
        point: new THREE.Vector3(
          FACTORY.x + body.x + body.w / 2,
          body.h,
          FACTORY.z + body.z
        ),
        outward: 1,
        origin: FACTORY
      };
    }
    const body = cityBodies.find((entry) => entry.col === route.col && entry.row === route.row)
      || cityBodies[0];
    return {
      body,
      // 城市在变电站东侧：导线从西侧过来，落在西立面
      point: new THREE.Vector3(
        CITY.x + body.x - body.w / 2,
        body.h,
        CITY.z + body.z
      ),
      outward: -1,
      origin: CITY
    };
  }

  const feederPoles = [];
  const feederCurves = [];
  const junctionSpots = [];

  feederRoutes.forEach((route) => {
    const from = new THREE.Vector3(route.from[0], route.from[1], route.from[2]);
    const target = resolveFeederTarget(route);
    const to = target.point;
    const control = from.clone().lerp(to, 0.5);
    // 跨度只有 150~200，垂弧给 3 左右就够，再大就会从别的厂房顶上"穿"过去
    control.y = Math.min(from.y, to.y) - 3.2;
    const curve = new THREE.QuadraticBezierCurve3(from, control, to);

    const isCity = route.side === 'city';
    const coreMaterial = isCity ? districtMaterials.feederCity : districtMaterials.feederFactory;
    const glowMaterial = isCity ? districtMaterials.feederCityGlow : districtMaterials.feederFactoryGlow;
    const pulseMaterial = isCity ? districtMaterials.feederCityPulse : districtMaterials.feederFactoryPulse;

    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 30, 0.75, 6, false),
      coreMaterial
    );
    wire.renderOrder = 12;
    wire.frustumCulled = false;
    feederRoot.add(wire);

    const glow = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 30, 2.8, 6, false),
      glowMaterial
    );
    glow.renderOrder = 11;
    glow.frustumCulled = false;
    feederRoot.add(glow);

    feederCurves.push({ curve, side: route.side });

    // 导线沿途的光点：配电方向一目了然
    const pulseCount = 2;
    for (let i = 0; i < pulseCount; i += 1) {
      const pulse = new THREE.Mesh(feederPulseGeometry, pulseMaterial);
      pulse.renderOrder = 13;
      pulse.frustumCulled = false;
      feederRoot.add(pulse);
      feederPulses.push({
        mesh: pulse,
        curve,
        phase: i / pulseCount,
        speed: 0.11
      });
    }

    // 中点立一根配电杆，让导线"有支撑"
    const midPoint = curve.getPointAt(0.5);
    feederPoles.push({
      x: midPoint.x,
      z: midPoint.z,
      h: midPoint.y + 1.2
    });

    junctionSpots.push({
      side: route.side,
      face: new THREE.Vector3(
        to.x + target.outward * 1.1,
        Math.min(target.body.h - 2.6, target.body.h * 0.62),
        to.z
      ),
      roof: to
    });
  });

  const poleGeometry = new THREE.CylinderGeometry(0.42, 0.62, 1, 8, 1, false);
  const poleMesh = new THREE.InstancedMesh(poleGeometry, M.steel, feederPoles.length);
  poleMesh.castShadow = false;
  poleMesh.receiveShadow = true;
  poleMesh.frustumCulled = false;
  feederPoles.forEach((pole, index) => {
    batchPosition.set(pole.x, pole.h / 2, pole.z);
    batchQuaternion.identity();
    batchScale.set(1, pole.h, 1);
    batchMatrix.compose(batchPosition, batchQuaternion, batchScale);
    poleMesh.setMatrixAt(index, batchMatrix);
  });
  poleMesh.instanceMatrix.needsUpdate = true;
  feederRoot.add(poleMesh);

  // 接线箱 + 引下线：把"线头落在墙上"这件事画实
  const junctionBoxes = junctionSpots.map((spot) => ({
    x: spot.face.x,
    z: spot.face.z,
    y: spot.face.y - 1.6,
    w: 2.8,
    h: 3.2,
    d: 2.8
  }));
  addInstancedBoxes(feederRoot, junctionBoxes, districtMaterials.busbar, null);

  [['city', districtMaterials.busThin], ['factory', districtMaterials.busThin]].forEach((entry) => {
    const side = entry[0];
    const drops = junctionSpots
      .filter((spot) => spot.side === side)
      .map((spot) => [
        new THREE.Vector3(spot.face.x, spot.face.y - 3.2, spot.face.z),
        new THREE.Vector3(spot.face.x, 0.6, spot.face.z)
      ]);
    if (drops.length) addLineBatch(feederRoot, drops, entry[1], 12);
  });

  function updateFeederPulses(time) {
    feederPulses.forEach((pulse) => {
      const t = (time * pulse.speed + pulse.phase) % 1;
      pulse.curve.getPointAt(t, pulse.mesh.position);
      const scale = 0.85 + Math.sin(time * 4 + pulse.phase * 12) * 0.18;
      pulse.mesh.scale.setScalar(scale);
    });
  }

  // ---------------------------------------------------------------------------
  // 5) 电能上网：发电机 → 升压站（GIS）→ 输电铁塔 → 降压变电站 → 配电网
  // ---------------------------------------------------------------------------
  // 既有能量链只画到「发电机」就断了，这里把电网侧接上：
  //   发电机 → 500kV GIS（升压/开关站）→ 沿铁塔列南下 → 末端塔进线 → 降压变电站
  //   → 顺着 6 回配电导线分别流进城市街区和工业厂房。
  // 全部挂在 energyRoot 下，跟随「能量流」开关；光点沿路径单向流动，方向就是电能流向。

  const energyGridCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(122, 45, 72),     // 发电机出口
    new THREE.Vector3(64, 52, 62),
    new THREE.Vector3(-10, 58, 50),
    new THREE.Vector3(-130, 60, 34),
    new THREE.Vector3(-240, 56, 26),
    new THREE.Vector3(-330, 49, 20),    // 500kV GIS（升压站）
    new THREE.Vector3(-410, 53, 12),
    new THREE.Vector3(-462, 64, -6),
    new THREE.Vector3(-470, 78, -46),
    new THREE.Vector3(-470, 85, -130),
    new THREE.Vector3(-470, 86, -224),
    new THREE.Vector3(-470, 78, -288),  // 铁塔列末端
    new THREE.Vector3(-470, 56, -320),
    new THREE.Vector3(-470, 38, -352),  // 进线龙门架
    new THREE.Vector3(-470, 31, -382),
    new THREE.Vector3(-470, 30, -405)   // 降压变电站母线
  ], false, 'centripetal');

  const energyGridTube = new THREE.Mesh(
    new THREE.TubeGeometry(energyGridCurve, 220, 0.62, 8, false),
    M.energy
  );
  energyGridTube.renderOrder = 20;
  energyGridTube.frustumCulled = false;
  energyRoot.add(energyGridTube);

  const energyGridGlow = new THREE.Mesh(
    new THREE.TubeGeometry(energyGridCurve, 220, 1.9, 8, false),
    M.energyGlow
  );
  energyGridGlow.renderOrder = 19;
  energyGridGlow.frustumCulled = false;
  energyRoot.add(energyGridGlow);

  [0.05, 0.16, 0.28, 0.4, 0.52, 0.64, 0.76, 0.88, 0.965].forEach((t) => {
    const point = energyGridCurve.getPointAt(t);
    const tangent = energyGridCurve.getTangentAt(t).normalize();
    const cone = new THREE.Mesh(arrowGeometry, M.energy);
    cone.scale.set(1.7, 4.4, 1.7);
    cone.position.copy(point);
    cone.quaternion.setFromUnitVectors(UP, tangent);
    cone.renderOrder = 21;
    cone.frustumCulled = false;
    energyRoot.add(cone);
  });

  const energyGridPulses = [];
  for (let i = 0; i < 5; i += 1) {
    const pulseMaterial = M.energy.clone();
    pulseMaterial.color.setHex(pulseColors[i % pulseColors.length]);
    const pulse = new THREE.Mesh(new THREE.SphereGeometry(1.25, 10, 8), pulseMaterial);
    pulse.renderOrder = 22;
    pulse.frustumCulled = false;
    energyGridPulses.push(pulse);
    energyRoot.add(pulse);
  }

  // 配电段：能量流继续沿 6 回导线流进城市与工厂，用的就是导线自己的曲线
  const deliveryPulseMaterial = M.energy.clone();
  deliveryPulseMaterial.color.setHex(0xffd479);
  const deliveryPulses = [];
  feederCurves.forEach((entry, index) => {
    const pulse = new THREE.Mesh(new THREE.SphereGeometry(1.05, 8, 6), deliveryPulseMaterial);
    pulse.renderOrder = 22;
    pulse.frustumCulled = false;
    energyRoot.add(pulse);
    deliveryPulses.push({
      mesh: pulse,
      curve: entry.curve,
      phase: (index % 3) / 3,
      speed: 0.22
    });
  });

  function updateEnergyGridPulses(time) {
    energyGridPulses.forEach((pulse, index) => {
      const t = (time * 0.07 + index / energyGridPulses.length) % 1;
      energyGridCurve.getPointAt(t, pulse.position);
      pulse.scale.setScalar(0.9 + Math.sin(time * 3 + index) * 0.13);
      pulse.material.color.setHex(pulseColors[index % pulseColors.length]);
    });
    deliveryPulses.forEach((pulse) => {
      const t = (time * pulse.speed + pulse.phase) % 1;
      pulse.curve.getPointAt(t, pulse.mesh.position);
      pulse.mesh.scale.setScalar(0.85 + Math.sin(time * 5 + pulse.phase * 9) * 0.15);
    });
  }

  // ===========================================================================
  // 标签
  // ===========================================================================

  const labelDefs = [
    {
      id: 'boiler',
      text: '锅炉',
      type: 'device',
      anchor: [B.x, 134, B.z],
      accent: '#d3a350',
      priority: 100,
      prefer: 'top'
    },
    {
      id: 'turbine',
      text: '汽轮发电机组',
      type: 'device',
      anchor: [LAYOUT.turbine.x + 100, 32, LAYOUT.turbine.z],
      accent: '#d27d5a',
      priority: 98,
      prefer: 'right'
    },
    {
      id: 'grid',
      text: '输电网',
      type: 'device',
      anchor: [LAYOUT.gridX, 103, -160],
      accent: '#66777e',
      priority: 80,
      prefer: 'top'
    },
    // ---- 次要建筑（煤场 / GIS / 泵房）---------------------------------------
    // 这三个是「区域背景」性质的标签：只用来交代三列总平面的归属，
    // 因此 type 降为 detail（视觉上更轻），priority 压到所有设备之下，
    // rank 6 是最低层——最后才尝试落位，中心区一挤就让位（宁可隐藏也不压模型）。
    {
      id: 'coalyard',
      text: '条形煤场',
      type: 'detail',
      anchor: [LAYOUT.coalYard.x, 30, LAYOUT.coalYard.z],
      accent: '#8a949a',
      priority: 62,
      prefer: 'top'
    },
    {
      id: 'gis',
      text: '500kV GIS',
      type: 'detail',
      anchor: [LAYOUT.gis.x, 44, LAYOUT.gis.z],
      accent: '#8a949a',
      priority: 60,
      prefer: 'top'
    },
    {
      id: 'scr',
      text: 'SCR 脱硝',
      type: 'detail',
      anchor: [LAYOUT.scr.x, 34, LAYOUT.scr.z],
      accent: '#78878b',
      priority: 89,
      prefer: 'top'
    },
    {
      id: 'aph',
      text: '空预器',
      type: 'detail',
      anchor: [LAYOUT.aph.x, 28, LAYOUT.aph.z],
      accent: '#78878b',
      priority: 89,
      prefer: 'top'
    },
    {
      id: 'esp',
      text: '电除尘',
      type: 'detail',
      anchor: [LAYOUT.esp.x, 38, LAYOUT.esp.z],
      accent: '#78878b',
      priority: 89,
      prefer: 'top'
    },
    {
      id: 'fgd',
      text: '脱硫塔',
      type: 'detail',
      anchor: [LAYOUT.fgd.x, 60, LAYOUT.fgd.z],
      accent: '#78878b',
      priority: 89,
      prefer: 'top'
    },
    {
      id: 'stack',
      text: '双管集束烟囱',
      type: 'detail',
      anchor: [LAYOUT.stack.x, STACK_TIP + 4, LAYOUT.stack.z],
      accent: '#78878b',
      priority: 88,
      prefer: 'right'
    },
    {
      id: 'condenser',
      text: '凝汽器',
      type: 'detail',
      anchor: [LAYOUT.condenser.x, 18, LAYOUT.condenser.z],
      accent: '#4d8ab0',
      priority: 78,
      prefer: 'bottom'
    },
    {
      id: 'pumpHouse',
      text: '循环水泵房',
      type: 'detail',
      anchor: [LAYOUT.pumpHouse.x, 22, LAYOUT.pumpHouse.z],
      accent: '#0aa99b',
      priority: 58,
      prefer: 'right'
    },
    {
      id: 'seawater',
      text: '海水直流冷却',
      type: 'flow',
      anchor: [-70, 12, 152],
      accent: '#0aa99b',
      priority: 88,
      prefer: 'left'
    },
    {
      id: 'feedwater',
      text: '给水 → 省煤器',
      type: 'flow',
      anchor: [-68, 12, 82],
      accent: '#2369e6',
      priority: 87,
      prefer: 'left'
    },
    {
      id: 'mainSteam',
      text: '主蒸汽 → 超高压缸',
      type: 'flow',
      anchor: [-76, 133, 28],
      accent: '#2369e6',
      priority: 88,
      prefer: 'top'
    },
    {
      id: 'reheat1',
      text: '一次再热',
      type: 'flow',
      anchor: [-73, 54, 79],
      accent: '#4f88f2',
      priority: 90,
      prefer: 'left'
    },
    {
      id: 'reheat2',
      text: '二次再热',
      type: 'flow',
      anchor: [-48, 38, 24],
      accent: '#4f88f2',
      priority: 89,
      prefer: 'left'
    },
    {
      id: 'hotReheat',
      text: '热再热 → 高压缸',
      type: 'flow',
      anchor: [-60, 118, 52],
      accent: '#4f88f2',
      priority: 87,
      prefer: 'top'
    },
    {
      id: 'furnace',
      text: '炉膛',
      type: 'detail',
      anchor: [B.x, 38, B.z],
      accent: '#c1774e',
      priority: 86,
      prefer: 'left',
      visible: () => state.boilerCut
    },
    {
      id: 'waterwall',
      text: '水冷壁',
      type: 'detail',
      anchor: [B.x + 12.8, 57, B.z + 2],
      accent: '#7898a8',
      priority: 84,
      prefer: 'left',
      visible: () => state.boilerCut
    },
    {
      id: 'superheater',
      text: '过热器',
      type: 'detail',
      anchor: [B.x + 4, 100, B.z - 6],
      accent: '#bf7649',
      priority: 82,
      prefer: 'left',
      visible: () => state.boilerCut
    },
    {
      id: 'reheater',
      text: '再热器',
      type: 'detail',
      anchor: [B.x + 4, 88, B.z - 5],
      accent: '#a75a58',
      priority: 82,
      prefer: 'left',
      visible: () => state.boilerCut
    },
    {
      id: 'economizer',
      text: '省煤器',
      type: 'detail',
      anchor: [B.x + 4, 119, B.z - 6],
      accent: '#678a83',
      priority: 82,
      prefer: 'left',
      visible: () => state.boilerCut
    },
    {
      id: 'uhp',
      text: '超高压缸',
      type: 'detail',
      anchor: [LAYOUT.turbine.x - 58, 25, LAYOUT.turbine.z],
      accent: '#8c4a35',
      priority: 89,
      prefer: 'top'
    },
    {
      id: 'hp',
      text: '高压缸',
      type: 'detail',
      anchor: [LAYOUT.turbine.x - 32, 28, LAYOUT.turbine.z],
      accent: '#ae5b44',
      priority: 88,
      prefer: 'top'
    },
    {
      id: 'ip',
      text: '中压缸',
      type: 'detail',
      anchor: [LAYOUT.turbine.x - 4, 30, LAYOUT.turbine.z],
      accent: '#c59a42',
      priority: 88,
      prefer: 'top'
    },
    {
      id: 'lpA',
      text: '低压缸 A',
      type: 'detail',
      anchor: [LAYOUT.turbine.x + 28, 32, LAYOUT.turbine.z],
      accent: '#658697',
      priority: 88,
      prefer: 'top'
    },
    {
      id: 'lpB',
      text: '低压缸 B',
      type: 'detail',
      anchor: [LAYOUT.turbine.x + 64, 32, LAYOUT.turbine.z],
      accent: '#7b9fae',
      priority: 88,
      prefer: 'top'
    },
    {
      id: 'rotor',
      text: '转子',
      type: 'detail',
      anchor: [LAYOUT.turbine.x + 22, 19, LAYOUT.turbine.z + 10],
      accent: '#59666b',
      priority: 84,
      prefer: 'left',
      visible: () => state.turbineCut
    },
    {
      id: 'chemical',
      text: '化学能 · 炉膛',
      type: 'energy',
      // 能量链四个标签直接锚在金色能量管线上（贴着管子浮着，不带引导线）。
      anchor: energyCurve.getPointAt(0.035).clone().add(new THREE.Vector3(0, 16, 0)).toArray(),
      accent: '#e8a52a',
      priority: 96,
      prefer: 'left',
      compact: true,
      visible: () => state.energy
    },
    {
      id: 'thermal',
      text: '热能 · 蒸汽',
      type: 'energy',
      anchor: energyCurve.getPointAt(0.34).clone().add(new THREE.Vector3(0, 18, 0)).toArray(),
      accent: '#e8a52a',
      priority: 96,
      prefer: 'top',
      compact: true,
      visible: () => state.energy
    },
    {
      id: 'mechanical',
      text: '机械能 · 转子',
      type: 'energy',
      anchor: energyCurve.getPointAt(0.66).clone().add(new THREE.Vector3(0, 18, 0)).toArray(),
      accent: '#e8a52a',
      priority: 95,
      prefer: 'right',
      compact: true,
      visible: () => state.energy
    },
    {
      id: 'electrical',
      text: '电能 · 发电机',
      type: 'energy',
      anchor: energyCurve.getPointAt(1).clone().add(new THREE.Vector3(6, 16, 2)).toArray(),
      accent: '#e8a52a',
      priority: 95,
      prefer: 'right',
      compact: true,
      visible: () => state.energy
    },
    // 全链路三块新区域：只在机位退到全景沙盘距离时才出现，
    // 近景看设备时不会多出三张离得老远的卡片去挤核心标签。
    {
      id: 'substation',
      text: '降压变电站',
      type: 'detail',
      anchor: [DISTRICT.substation.x, 34, DISTRICT.substation.z],
      accent: '#5ad8ff',
      priority: 70,
      prefer: 'top',
      visible: () => isOverviewDistance()
    },
    {
      id: 'factory',
      text: '工业厂房',
      type: 'detail',
      anchor: [DISTRICT.factory.x, 60, DISTRICT.factory.z],
      accent: '#ffc857',
      priority: 69,
      prefer: 'top',
      visible: () => isOverviewDistance()
    },
    {
      id: 'city',
      text: '城市街区',
      type: 'detail',
      anchor: [DISTRICT.city.x, 52, DISTRICT.city.z],
      accent: '#5ad8ff',
      priority: 68,
      prefer: 'top',
      visible: () => isOverviewDistance()
    }
  ];

  const labelItems = labelDefs.map((def) => {
    const element = document.createElement('div');
    element.className = `label label--${def.type}`;
    element.textContent = def.text;
    element.style.setProperty('--tag-accent', def.accent);
    labelLayer.appendChild(element);

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', 'leader');
    path.setAttribute('stroke', def.accent);
    leaderLayer.appendChild(path);

    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('class', 'leader-dot');
    dot.setAttribute('r', '2.7');
    dot.setAttribute('fill', def.accent);
    leaderLayer.appendChild(dot);

    return {
      def,
      element,
      path,
      dot,
      width: 0,
      height: 0,
      anchor: new THREE.Vector3(...def.anchor)
    };
  });

  function measureLabels() {
    labelItems.forEach((item) => {
      item.width = item.element.offsetWidth || 80;
      item.height = item.element.offsetHeight || 24;
    });
  }

  function hideLabel(item) {
    item.element.classList.remove('is-visible');
    item.path.classList.remove('is-visible');
    item.dot.classList.remove('is-visible');
  }

  function projectPoint(point) {
    const projected = point.clone().project(camera);
    return {
      x: (projected.x * 0.5 + 0.5) * window.innerWidth,
      y: (-projected.y * 0.5 + 0.5) * window.innerHeight,
      z: projected.z
    };
  }

  function overlapArea(a, b) {
    const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return width * height;
  }

  function rectFromPoints(points, padding = 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    points.forEach((point) => {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    });

    return {
      left: minX - padding,
      top: minY - padding,
      right: maxX + padding,
      bottom: maxY + padding
    };
  }

  const protectedGroups = [
    { object: boilerRoot, padding: 3 },
    { object: turbineRoot, padding: 3 },
    { object: condenserRoot, padding: 2 },
    { object: pumpHouseRoot, padding: 2 },
    { object: flueGroups.scr, padding: 2 },
    { object: flueGroups.aph, padding: 2 },
    { object: flueGroups.esp, padding: 2 },
    { object: flueGroups.fgd, padding: 2 },
    { object: flueGroups.stack, padding: 2 },
    { object: coalYardRoot, padding: 3 },
    { object: gisRoot, padding: 3 }
  ];

  const protectedBoxes = protectedGroups.map((entry) => ({
    object: entry.object,
    padding: entry.padding,
    box: new THREE.Box3()
  }));

  const tempVector = new THREE.Vector3();
  const tempCorners = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3()
  ];

  function screenBoxForObject(worldBox, padding) {
    if (!worldBox || worldBox.isEmpty()) return null;

    const min = worldBox.min;
    const max = worldBox.max;
    tempCorners[0].set(min.x, min.y, min.z);
    tempCorners[1].set(max.x, min.y, min.z);
    tempCorners[2].set(min.x, max.y, min.z);
    tempCorners[3].set(max.x, max.y, min.z);
    tempCorners[4].set(min.x, min.y, max.z);
    tempCorners[5].set(max.x, min.y, max.z);
    tempCorners[6].set(min.x, max.y, max.z);
    tempCorners[7].set(max.x, max.y, max.z);

    const screenPoints = tempCorners.map((corner) => {
      tempVector.copy(corner).project(camera);
      return {
        x: (tempVector.x * 0.5 + 0.5) * window.innerWidth,
        y: (-tempVector.y * 0.5 + 0.5) * window.innerHeight
      };
    });

    const rect = rectFromPoints(screenPoints, padding);
    if (rect.right < 0 || rect.left > window.innerWidth || rect.bottom < 0 || rect.top > window.innerHeight) {
      return null;
    }
    return rect;
  }

  // 静态设备的屏幕包围盒只需计算一次，后续每帧只做投影。
  protectedBoxes.forEach((entry) => {
    entry.box.setFromObject(entry.object);
  });

  // 标签层级：数字越小越重要。空间不足时按 rank 从大到小依次牺牲。
  //   0 核心设备（锅炉 / 汽轮发电机组）——不允许消失；
  //   1 主要设备（输电网）；
  //   2 关键结构 / 烟气岛 / 能量链（含五缸这一排）；
  //   3 一般细节（凝汽器、海水直冷、转子）；
  //   4 流水线标签（给水 / 主蒸汽 / 一次再热 / 二次再热 / 热再热）——最容易被隐藏；
  //   5 剖切时才有意义的锅炉内部标签；
  //   6 次要建筑（条形煤场 / GIS / 泵房 / 全链路三块新区域）——最后落位，挤就隐藏。
  const LABEL_RANK = {
    boiler: 0,
    turbine: 0,
    grid: 1,
    pumpHouse: 6,
    coalyard: 6,
    gis: 6,
    substation: 6,
    factory: 6,
    city: 6,
    scr: 2,
    aph: 2,
    esp: 2,
    fgd: 2,
    stack: 2,
    uhp: 2,
    hp: 2,
    ip: 2,
    lpA: 2,
    lpB: 2,
    chemical: 2,
    thermal: 2,
    mechanical: 2,
    electrical: 2,
    condenser: 3,
    seawater: 3,
    reheat1: 4,
    reheat2: 4,
    rotor: 3,
    feedwater: 4,
    mainSteam: 4,
    hotReheat: 4,
    furnace: 5,
    waterwall: 5,
    superheater: 5,
    reheater: 5,
    economizer: 5
  };

  // 每一层的数量上限：屏幕再大也不铺满整屏。
  // rank 1 只剩「输电网」这一个区域名。
  // rank 2 扩容到 11：五缸四排汽使缸体标签从 3 个变成 5 个。
  // rank 4（流水线标签）只留 2 个：蓝色管线标签一旦靠近核心标签就整体让位。
  // rank 6 是次要建筑（煤场 / GIS / 泵房），最多 3 个，挤不下就整组让位。
  // rank 6 是次要建筑（煤场 / GIS / 泵房 / 变电站 / 工厂 / 城市），最多 5 个，挤不下就整组让位。
  const RANK_LIMITS = { 0: 3, 1: 3, 2: 11, 3: 5, 4: 2, 5: 6, 6: 5 };

  // 每一层允许的引导线最大长度（像素）。超长引导线是「标签满天飞、连线打结」的主因。
  // rank 6 的锚点离画面中心远，给得稍宽，但它本来就排在最后一轮，长线很少会被用到。
  const RANK_LEADER_BUDGET = { 0: 330, 1: 290, 2: 235, 3: 195, 4: 180, 5: 210, 6: 250 };

  function rankFor(item) {
    const rank = LABEL_RANK[item.def.id];
    return rank === undefined ? 3 : rank;
  }

  function makeCandidates(anchor, itemWidth, itemHeight, prefer) {
    const gap = 28;
    const halfW = itemWidth / 2;
    const halfH = itemHeight / 2;

    const top = { x: anchor.x, y: anchor.y - gap - halfH };
    const bottom = { x: anchor.x, y: anchor.y + gap + halfH };
    const left = { x: anchor.x - gap - halfW, y: anchor.y };
    const right = { x: anchor.x + gap + halfW, y: anchor.y };
    const topLeft = { x: anchor.x - halfW - 10, y: anchor.y - gap - halfH - 6 };
    const topRight = { x: anchor.x + halfW + 10, y: anchor.y - gap - halfH - 6 };
    const bottomLeft = { x: anchor.x - halfW - 10, y: anchor.y + gap + halfH + 6 };
    const bottomRight = { x: anchor.x + halfW + 10, y: anchor.y + gap + halfH + 6 };
    const higher = { x: anchor.x - halfW - 46, y: anchor.y - 96 - halfH };

    // 只保留近场候选：远场候选（左右 130+ 像素那种）会画出横穿整个画面的长引导线。
    const sets = {
      top: [top, topLeft, topRight, higher, right, left, bottom],
      bottom: [bottom, bottomLeft, bottomRight, right, left, top, higher],
      left: [left, topLeft, bottomLeft, top, higher, bottom, right],
      right: [right, topRight, bottomRight, top, higher, bottom, left]
    };
    return sets[prefer] || sets.top;
  }

  let panelRect = { left: 0, top: 0, right: 0, bottom: 0 };

  // 引导线终点：矩形边上离锚点最近的位置（与 positionLabel 保持一致）。
  function leaderTarget(rect, projected) {
    const x = Math.max(rect.left + 5, Math.min(rect.right - 5, projected.x));
    const y = Math.max(rect.top + 5, Math.min(rect.bottom - 5, projected.y));
    return { x, y, length: Math.hypot(x - projected.x, y - projected.y) };
  }

  // 两条线段是否相交（用于拒绝互相穿插的引导线）。
  function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
    const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
    const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
    const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    return d1 * d2 < 0 && d3 * d4 < 0;
  }

  function positionLabel(item, projected, best) {
    const rect = best.rect;
    const target = best.leader;
    const showLeader = target.length > 14;

    item.element.style.transform = `translate3d(${Math.round(rect.left)}px, ${Math.round(rect.top)}px, 0)`;
    item.element.classList.add('is-visible');

    if (showLeader) {
      item.path.setAttribute('d', `M ${projected.x.toFixed(1)} ${projected.y.toFixed(1)} L ${target.x.toFixed(1)} ${target.y.toFixed(1)}`);
      item.path.classList.add('is-visible');
      item.dot.setAttribute('cx', projected.x.toFixed(1));
      item.dot.setAttribute('cy', projected.y.toFixed(1));
      item.dot.classList.add('is-visible');
    } else {
      item.path.classList.remove('is-visible');
      item.dot.classList.remove('is-visible');
    }
  }

  function updateLabelLayout() {
    if (!labelItems.length) return;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const margin = 12;

    const hudRect = hud.getBoundingClientRect();
    panelRect = {
      left: hudRect.left - 10,
      top: hudRect.top - 10,
      right: hudRect.right + 10,
      bottom: hudRect.bottom + 10
    };

    const protectRects = [];
    protectedBoxes.forEach((entry) => {
      const rect = screenBoxForObject(entry.box, entry.padding);
      if (rect) protectRects.push(rect);
    });

    // 锅炉在屏幕上的跨度：内部细部标签（rank 5）只在已经放大到能看清炉膛时才有意义。
    const boilerRect = screenBoxForObject(protectedBoxes[0].box, 0);
    const boilerSpan = boilerRect
      ? Math.min(boilerRect.right - boilerRect.left, boilerRect.bottom - boilerRect.top)
      : 0;

    const placed = [];
    const placedLeaders = [];
    // 核心设备标签（rank 0/1）的矩形：低优先级标签靠近它们就让位。
    const coreRects = [];
    // 能量链胶囊（化学能 / 热能 / 机械能 / 电能）的矩形：管线标签必须给它让路。
    const energyRects = [];
    const rankCount = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, energy: 0 };

    function paddedOverlap(rect, other, pad) {
      if (other.right + pad <= rect.left || other.left - pad >= rect.right) return false;
      if (other.bottom + pad <= rect.top || other.top - pad >= rect.bottom) return false;
      return true;
    }

    function conflictsWithPlaced(rect) {
      // 6 px 在暗场里两张标签几乎贴在一起（描边 + 阴影会糊成一块），
      // 放宽到 10 px，标签之间才有肉眼可辨的缝。
      return placed.some((other) => paddedOverlap(rect, other, 10));
    }

    function conflictsWithDevices(rect) {
      return protectRects.some((protect) => paddedOverlap(rect, protect, 1));
    }

    function conflictsWithPanel(rect) {
      return overlapArea(rect, panelRect) > 0;
    }

    function conflictsWithLeaders(target, from) {
      return placedLeaders.some((line) => segmentsCross(
        from.x, from.y, target.x, target.y,
        line.x1, line.y1, line.x2, line.y2
      ));
    }

    // 终极防重叠：低优先级标签（流水线 / 剖切内部）靠近核心设备标签时必须让位，
    // 宁可整条不显示，也不要贴着「锅炉」「汽轮发电机组」这些大标题挤在一起。
    function conflictsWithCore(rect) {
      return coreRects.some((core) => paddedOverlap(rect, core, 46));
    }

    // 能量标签 > 管线标签：能量胶囊先落位，流水线标签（给水 / 主蒸汽 / 再热…）
    // 只要贴近能量胶囊 20 px 就让位 —— 放不下就整条隐藏，绝不再压在能量胶囊上。
    function conflictsWithEnergy(rect) {
      return energyRects.some((energy) => paddedOverlap(rect, energy, 20));
    }

    function fitsViewport(rect) {
      return rect.left >= margin - 2
        && rect.top >= margin - 2
        && rect.right <= viewportWidth - margin + 2
        && rect.bottom <= viewportHeight - margin + 2;
    }

    // 硬约束选位：任何一条冲突都直接丢弃这个候选位置，而不是「带巨大惩罚分勉强放下」。
    // 只有核心设备标签会在第二遍放宽「可以压在模型上」，但依然不许压住别的标签。
    function pickSlot(item, projected, rank, relax) {
      // compact 标签（能量链）：只在锚点周围一圈近场候选里找位置，
      // 让胶囊贴着金色管线浮着；实在挤就拉一根很短的引导线，不会飞出去。
      const compact = item.def.compact === true;
      const leaderBudget = compact
        ? 110
        : (RANK_LEADER_BUDGET[rank] === undefined ? 200 : RANK_LEADER_BUDGET[rank]);
      const candidates = compact
        ? (() => {
          const w = item.width;
          const h = item.height;
          return [
            { x: projected.x, y: projected.y },
            { x: projected.x, y: projected.y - h * 1.35 },
            { x: projected.x, y: projected.y + h * 1.35 },
            { x: projected.x - w * 0.62, y: projected.y - h * 0.35 },
            { x: projected.x + w * 0.62, y: projected.y - h * 0.35 },
            { x: projected.x - w * 0.85, y: projected.y - h * 1.7 },
            { x: projected.x + w * 0.85, y: projected.y - h * 1.7 },
            { x: projected.x - w * 0.85, y: projected.y + h * 1.7 },
            { x: projected.x + w * 0.85, y: projected.y + h * 1.7 }
          ];
        })()
        : makeCandidates(projected, item.width, item.height, item.def.prefer);
      const maxTop = Math.max(
        margin,
        Math.min(viewportHeight - item.height - margin, panelRect.top - item.height - 10)
      );
      let best = null;

      candidates.forEach((candidate, index) => {
        const left = Math.max(
          margin,
          Math.min(viewportWidth - item.width - margin, candidate.x - item.width / 2)
        );
        const top = Math.max(margin, Math.min(maxTop, candidate.y - item.height / 2));
        const rect = { left, top, right: left + item.width, bottom: top + item.height };

        if (!fitsViewport(rect)) return;
        if (conflictsWithPlaced(rect)) return;
        if (conflictsWithPanel(rect)) return;
        if (rank >= 4 && conflictsWithCore(rect)) return;
        if (rank >= 4 && conflictsWithEnergy(rect)) return;
        if (!compact && !relax.allowDeviceOverlap && conflictsWithDevices(rect)) return;

        const leader = leaderTarget(rect, projected);
        if (leader.length > leaderBudget) return;
        if (!relax.allowLeaderCross && conflictsWithLeaders(leader, projected)) return;

        const score = index * 10 + Math.hypot(
          rect.left + item.width / 2 - projected.x,
          rect.top + item.height / 2 - projected.y
        );
        if (!best || score < best.score) {
          best = { rect, leader, score };
        }
      });

      return best;
    }

    function inScreenRange(projected) {
      return projected.z < 1
        && projected.x > -160
        && projected.x < viewportWidth + 160
        && projected.y > -120
        && projected.y < viewportHeight + 120;
    }

    function commitSlot(item, projected, slot) {
      positionLabel(item, projected, slot);
      placed.push(slot.rect);
      if (rankFor(item) <= 1) {
        coreRects.push(slot.rect);
      }
      if (item.def.type === 'energy') {
        energyRects.push(slot.rect);
      }
      if (slot.leader.length > 14) {
        placedLeaders.push({
          x1: projected.x,
          y1: projected.y,
          x2: slot.leader.x,
          y2: slot.leader.y
        });
      }
    }

    // ---- 1) 收集可见标签，按层级 + 优先级排序 ------------------------------
    const ordered = [];
    labelItems.forEach((item) => {
      if (item.def.visible && !item.def.visible()) {
        hideLabel(item);
        return;
      }
      ordered.push({ item, rank: rankFor(item), priority: item.def.priority, done: false });
    });
    ordered.sort((a, b) => (a.rank - b.rank) || (b.priority - a.priority));

    function placeEntry(entry) {
      const { item, rank } = entry;
      entry.done = true;

      // 能量链标签单独计数（每颗都是小胶囊，四个全显示也不会挤）。
      const isEnergy = item.def.type === 'energy';
      const bucket = isEnergy ? 'energy' : rank;
      const limit = isEnergy ? 4 : (RANK_LIMITS[rank] === undefined ? 5 : RANK_LIMITS[rank]);
      if (rankCount[bucket] >= limit) {
        hideLabel(item);
        return;
      }

      // 锅炉内部细部（炉膛 / 水冷壁 / 过热器…）在远景下只会挤在锅炉上，
      // 没有信息价值：锅炉在屏幕上占得太小时直接不显示。
      // 注意只针对 rank 5：rank 6 的次要建筑标签跟锅炉缩放无关。
      if (rank === 5 && boilerSpan < 240) {
        hideLabel(item);
        return;
      }

      const projected = projectPoint(item.anchor);
      if (!inScreenRange(projected)) {
        hideLabel(item);
        return;
      }

      let best = pickSlot(item, projected, rank, {
        allowDeviceOverlap: false,
        allowLeaderCross: false
      });

      // 退一步：允许压在设备轮廓上——标签有不透明底，盖住模型可以接受；
      // 但「与其它标签重叠」「压住 HUD」「引导线过长/交叉」依然是硬红线。
      // 流水线标签（rank 4）不给这个让步：它们必须待在干净的空位里，
      // 否则就隐藏，避免在设备上堆成一串。
      // rank 5 是剖切内部标签，放大后本来就整个落在锅炉轮廓内，必须允许。
      // rank 6（次要建筑）锚点落在厂房体量正中，也需要这个让步才能贴在自己上方；
      // 但它排在最后一轮、type 是 detail，中心区一挤就先被丢掉。
      if (!best && (rank <= 3 || rank >= 5)) {
        best = pickSlot(item, projected, rank, {
          allowDeviceOverlap: true,
          allowLeaderCross: rank === 0
        });
      }

      if (!best) {
        hideLabel(item);
        return;
      }

      commitSlot(item, projected, best);
      rankCount[bucket] += 1;
    }

    // ---- 2) 核心设备（锅炉 / 汽轮发电机组 / 冷却塔）与输电网 ----------------
    ordered.filter((entry) => entry.rank <= 1).forEach(placeEntry);

    // ---- 3) 五缸整排定位：超高压/高压/中压/低压A/低压B 要么整齐显示，要么整组隐藏 ----
    const stageIds = ['uhp', 'hp', 'ip', 'lpA', 'lpB'];
    const stageEntries = stageIds.map((id) => ordered.find((entry) => entry.item.def.id === id));
    const stagesAvailable = stageEntries.every((entry) => entry && !entry.done);

    if (stagesAvailable) {
      const stageProjected = stageEntries.map((entry) => projectPoint(entry.item.anchor));
      const stagesProjected = stageProjected.every((projected) => inScreenRange(projected));
      const stageSlotsLeft = RANK_LIMITS[2] - rankCount[2];
      let stageBest = null;

      if (stagesProjected && stageSlotsLeft >= stageEntries.length) {
        const widths = stageEntries.map((entry) => entry.item.width);
        const heights = stageEntries.map((entry) => entry.item.height);
        const gap = 8;
        const totalWidth = widths.reduce((sum, width) => sum + width, 0) + gap * 2;
        const avgX = stageProjected.reduce((sum, point) => sum + point.x, 0) / stageProjected.length;
        const minAnchorY = Math.min(...stageProjected.map((point) => point.y));
        const baseTop = minAnchorY - 58;
        const xCandidates = [0, 36, 72, -36, 100];
        const yCandidates = [0, -34, -68, 26];

        xCandidates.forEach((xOffset, xIndex) => {
          const startLeft = Math.max(
            margin,
            Math.min(viewportWidth - totalWidth - margin, avgX + 65 - totalWidth / 2 + xOffset)
          );

          yCandidates.forEach((yOffset, yIndex) => {
            let cursor = startLeft;
            let score = xIndex * 12 + yIndex * 9;
            let ok = true;
            const rects = [];
            const leaders = [];

            stageEntries.forEach((entry, index) => {
              const top = Math.max(margin, Math.min(
                panelRect.top - entry.item.height - 12,
                baseTop - entry.item.height / 2 + yOffset
              ));
              const rect = {
                left: cursor,
                top,
                right: cursor + widths[index],
                bottom: top + heights[index]
              };
              cursor += widths[index] + gap;

              const leader = leaderTarget(rect, stageProjected[index]);
              score += leader.length * 0.25;

              if (!fitsViewport(rect)
                || conflictsWithPlaced(rect)
                || conflictsWithPanel(rect)
                || leader.length > RANK_LEADER_BUDGET[2]
                || conflictsWithLeaders(leader, stageProjected[index])) {
                ok = false;
              }

              rects.push(rect);
              leaders.push(leader);
            });

            if (!ok) return;
            if (!stageBest || score < stageBest.score) {
              stageBest = { score, rects, leaders };
            }
          });
        });
      }

      stageEntries.forEach((entry, index) => {
        entry.done = true;
        if (!stageBest) {
          hideLabel(entry.item);
          return;
        }
        const slot = { rect: stageBest.rects[index], leader: stageBest.leaders[index] };
        commitSlot(entry.item, stageProjected[index], slot);
        rankCount[2] += 1;
      });
    }

    // ---- 3.5) 能量链标签：三段缸整排定位完成后再贴到金色管线上 -------------
    ordered
      .filter((entry) => !entry.done && entry.item.def.type === 'energy')
      .forEach(placeEntry);

    // ---- 4) 其余层级依次尝试：放不下就隐藏，绝不叠着显示 -------------------
    ordered.forEach((entry) => {
      if (entry.done) return;
      placeEntry(entry);
    });
  }

  // ===========================================================================
  // 交互状态与读数
  // ===========================================================================

  // ---- 全景沙盘机位 ---------------------------------------------------------
  // 默认机位是贴着主厂房的近景（看设备细节）；全链路往南扩出去之后，另给一个
  // 退到 ~1500 距离、俯角 45° 的「沙盘」机位，HUD 按钮在两个机位之间平滑切换。
  // 方位角取 25°（东北侧），东西向仍然「西在左、东在右」：
  //   工业厂房在最左、降压变电站在中间、城市街区在右，电厂本体压在画面下方，
  //   发 → 输 → 变 → 配 → 用 一条链从下往上排开。
  const HOME_VIEW = {
    position: CAMERA_START.clone(),
    target: CAMERA_TARGET.clone()
  };
  const OVERVIEW_VIEW = {
    position: new THREE.Vector3(315, 1134, 864),
    target: new THREE.Vector3(-160, 10, -155)
  };
  // 机位退到这个距离以外，才认为是在看沙盘：全链路三块区域的标签这时才出现。
  const OVERVIEW_TRIGGER = 880;
  let overviewOn = false;
  let cameraTween = null;

  function isOverviewDistance() {
    return camera.position.distanceTo(controls.target) > OVERVIEW_TRIGGER;
  }

  function moveCameraTo(view) {
    cameraTween = {
      fromPosition: camera.position.clone(),
      toPosition: view.position.clone(),
      fromTarget: controls.target.clone(),
      toTarget: view.target.clone(),
      t: 0
    };
  }

  const state = {
    load: 100,
    air: 100,
    tier: 'advanced',
    boilerCut: true,
    turbineCut: true,
    energy: false,
    theme: 'light'
  };

  // 排放基准：
  //   ultra    国内超低排放通用限值水平；
  //   advanced 国能北仑电厂 9 号 1000MW 二次再热机组实测水平（SO₂ 1.9 / NOx 13.2 / 颗粒物 0.3）。
  // 默认档位取 advanced：面板下方的限值小字就是北仑 9 号机组的先进目标。
  const tierData = {
    ultra: {
      so2: 22.4,
      noxBase: 34,
      noxSwing: 8,
      dust: 6,
      limits: [35, 50, 10]
    },
    advanced: {
      so2: 1.9,
      noxBase: 13.2,
      noxSwing: 1.6,
      dust: 0.3,
      limits: [1.9, 13.2, 0.3]
    }
  };

  // 100% 负荷基准（北仑 9 号机组）：供电煤耗 257.24 gce/kWh。
  // 全厂效率由煤耗反推：η = 3600 / (煤耗 × 标准煤发热量) = 47.75%。
  const COAL_CONSUMPTION_100 = 257.24;
  const GCE_CALORIFIC = 29.307;

  const loadSlider = document.getElementById('load-slider');
  const airSlider = document.getElementById('air-slider');
  const loadValue = document.getElementById('load-value');
  const airValue = document.getElementById('air-value');
  const loadReadout = document.getElementById('load-readout');
  const coalValue = document.getElementById('coal-value');
  const efficiencyValue = document.getElementById('efficiency-value');
  const so2Value = document.getElementById('so2-value');
  const noxValue = document.getElementById('nox-value');
  const dustValue = document.getElementById('dust-value');
  const limitLine = document.getElementById('limit-line');
  const tierButtons = Array.from(document.querySelectorAll('.segment'));
  const energyToggle = document.getElementById('energy-toggle');
  const boilerClipToggle = document.getElementById('boiler-clip');
  const turbineClipToggle = document.getElementById('turbine-clip');
  const overviewToggle = document.getElementById('overview-toggle');
  const themeToggle = document.getElementById('theme-toggle');
  const themeToggleMode = themeToggle ? themeToggle.querySelector('.theme-toggle__mode') : null;

  // HUD 上的「切换风格」按钮：文字固定，用旁边的小字和按钮状态标出当前主题。
  function updateThemeButton() {
    if (!themeToggle) return;
    const cyber = themeState.theme === 'cyber';
    themeToggle.classList.toggle('is-on', cyber);
    themeToggle.setAttribute('aria-pressed', String(cyber));
    themeToggle.setAttribute('data-theme', themeState.theme);
    themeToggle.setAttribute(
      'aria-label',
      cyber ? '当前为暗黑赛博风格，点击切换到明亮实景' : '当前为明亮实景风格，点击切换到暗黑赛博'
    );
    if (themeToggleMode) themeToggleMode.textContent = cyber ? '暗黑赛博' : '明亮实景';
  }

  function updateRangeFill(input) {
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const percentage = ((value - min) / (max - min)) * 100;
    input.style.setProperty('--fill', `${percentage}%`);
  }

  function updateMetrics() {
    const load = state.load;
    const air = state.air;
    const tier = tierData[state.tier];

    // 用电端（城市 / 工厂 / 电网）的灯光跟着负荷走
    applyGridLoad(load / 100);

    // 煤耗随负荷变化：50% 负荷时约 +8.6%（与原曲线同斜率）；效率由煤耗反推，不再独立给定。
    const coal = COAL_CONSUMPTION_100 * (1 + 0.086 * ((100 - load) / 50));
    const efficiency = (3600 / (coal * GCE_CALORIFIC)) * 100;
    const loadFactor = 0.82 + 0.18 * (load / 100);
    const airDeviation = (air - 100) / 40;
    const so2 = tier.so2 * loadFactor;
    const nox = (tier.noxBase + airDeviation * tier.noxSwing) * loadFactor;
    const dust = tier.dust * loadFactor;

    loadValue.value = `${Math.round(load)}%`;
    airValue.value = `${Math.round(air)}%`;
    loadReadout.textContent = load.toFixed(1);
    coalValue.textContent = coal.toFixed(2);
    efficiencyValue.textContent = efficiency.toFixed(2);
    so2Value.textContent = so2.toFixed(1);
    noxValue.textContent = nox.toFixed(1);
    // 先进机组档位的颗粒物是 0.3 量级，1 位小数看不出差别，这里放开到 2 位。
    dustValue.textContent = dust < 1 ? dust.toFixed(2) : dust.toFixed(1);

    const [so2Limit, noxLimit, dustLimit] = tier.limits;
    limitLine.textContent = `限值 SO₂ ≤ ${so2Limit} · NOx ≤ ${noxLimit} · 颗粒物 ≤ ${dustLimit} mg/Nm³`;

    updateRangeFill(loadSlider);
    updateRangeFill(airSlider);
  }

  function updateToggleButton(button, active) {
    button.classList.toggle('is-on', active);
    button.setAttribute('aria-pressed', String(active));
  }

  function syncTierButtons() {
    tierButtons.forEach((button) => {
      const active = button.dataset.tier === state.tier;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function syncSceneToggles() {
    updateToggleButton(energyToggle, state.energy);
    updateToggleButton(boilerClipToggle, state.boilerCut);
    updateToggleButton(turbineClipToggle, state.turbineCut);
    energyRoot.visible = state.energy;
    setClipping(boilerClipMaterials, boilerClipPlane, state.boilerCut);
    setClipping(turbineClipMaterials, turbineClipPlane, state.turbineCut);
  }

  loadSlider.addEventListener('input', () => {
    state.load = Number(loadSlider.value);
    updateMetrics();
  });

  airSlider.addEventListener('input', () => {
    state.air = Number(airSlider.value);
    updateMetrics();
  });

  tierButtons.forEach((button) => {
    button.addEventListener('click', () => {
      state.tier = button.dataset.tier;
      syncTierButtons();
      updateMetrics();
    });
  });

  energyToggle.addEventListener('click', () => {
    state.energy = !state.energy;
    syncSceneToggles();
  });

  boilerClipToggle.addEventListener('click', () => {
    state.boilerCut = !state.boilerCut;
    syncSceneToggles();
  });

  turbineClipToggle.addEventListener('click', () => {
    state.turbineCut = !state.turbineCut;
    syncSceneToggles();
  });

  overviewToggle.addEventListener('click', () => {
    overviewOn = !overviewOn;
    updateToggleButton(overviewToggle, overviewOn);
    moveCameraTo(overviewOn ? OVERVIEW_VIEW : HOME_VIEW);
  });

  // 一键切换：明亮实景 ↔ 暗黑赛博
  if (themeToggle) {
    themeToggle.addEventListener('click', toggleTheme);
  }

  // 用户一旦拖拽，正在进行的机位过渡立刻让位给手动操作。
  controls.addEventListener('start', () => {
    cameraTween = null;
  });

  syncSceneToggles();
  syncTierButtons();
  updateMetrics();

  // ===========================================================================
  // 自适应与渲染
  // ===========================================================================

  // gl_PointSize 以设备像素计（受 DPR 影响），这里换算成「世界尺寸 -> 像素」的系数。
  function updatePlumeScale() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const halfFov = THREE.MathUtils.degToRad(camera.fov) * 0.5;
    plumePointScale.value = (window.innerHeight * ratio * 0.5) / Math.tan(halfFov);
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    if (post.enabled && post.composer) {
      post.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      post.composer.setSize(width, height);
    }
    leaderLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);
    updatePlumeScale();
    measureLabels();
    updateLabelLayout();
  }

  window.addEventListener('resize', resize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resize);
  }

  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    const delta = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    // 机位过渡（近景 ↔ 全景沙盘）：cubic ease-out，0.9 秒收住。
    if (cameraTween) {
      cameraTween.t = Math.min(1, cameraTween.t + delta / 0.9);
      const eased = 1 - Math.pow(1 - cameraTween.t, 3);
      camera.position.lerpVectors(cameraTween.fromPosition, cameraTween.toPosition, eased);
      controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, eased);
      if (cameraTween.t >= 1) cameraTween = null;
    }

    // 主题过渡（明亮 ↔ 赛博）：0.5 秒内把背景、光照、材质、泛光一起渐变过去，
    // 不做生硬切换。过渡期间只改取值，不重建任何对象。
    if (themeState.tween) {
      const startedAt = themeState.tween.startedAt;
      const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      const k = Math.min(1, elapsedMs / (THEME_FADE_SECONDS * 1000));
      const eased = 1 - Math.pow(1 - k, 3);
      themeState.progress = themeState.tween.from
        + (themeState.tween.to - themeState.tween.from) * eased;
      if (k >= 1) {
        themeState.progress = themeState.tween.to;
        themeState.tween = null;
        // 过渡结束：把 transparent / depthWrite 精确对齐到目标主题
        syncThemeMaterialFlags(themeState.theme, true);
      }
      applyThemeProgress(themeState.progress);
    }

    controls.update();
    updateFlowMarkers(elapsed);
    updateFeederPulses(elapsed);
    plumes.forEach((plume) => plume.update(delta, elapsed));

    if (state.energy) {
      energyPulses.forEach((pulse, index) => {
        const t = (elapsed * 0.075 + index / energyPulses.length) % 1;
        const point = energyCurve.getPointAt(t);
        const tangent = energyCurve.getTangentAt(t).normalize();
        pulse.position.copy(point);
        pulse.scale.setScalar(0.9 + Math.sin(elapsed * 3 + index) * 0.13);
        pulse.material.color.setHex(pulseColors[index % pulseColors.length]);
      });
      updateEnergyGridPulses(elapsed);
    }

    if (post.enabled) {
      post.composer.render(delta);
    } else {
      renderer.render(scene, camera);
    }
    updateLabelLayout();
  }

  // ===========================================================================
  // 发光描边 + 后期泛光
  // ===========================================================================

  // 1) 玻璃外壳统一描一圈青色边线：这是「线框 / 全息」观感的关键。
  //    明亮实景模式下这圈线会淡出到 0（见 applyThemeProgress）。
  const themeEdgeGroup = { material: null, count: 0 };

  function addNeonEdges(root, materials, color, opacity, thresholdDeg) {
    const lineMaterial = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      toneMapped: false,
      depthWrite: false
    });
    themeEdgeGroup.material = lineMaterial;
    const targets = [];
    root.traverse((object) => {
      if (object.isMesh && materials.indexOf(object.material) !== -1) {
        targets.push(object);
      }
    });
    targets.forEach((mesh) => {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry, thresholdDeg),
        lineMaterial
      );
      edges.renderOrder = 9;
      edges.frustumCulled = false;
      mesh.add(edges);
    });
    themeEdgeGroup.count = targets.length;
    return targets.length;
  }

  const edgeTargetCount = addNeonEdges(plantRoot, GLASS_SHELLS, THEME.edge, 0.62, 24);

  // 2) 地面网格：数字孪生底纹（只在暗场里加，白天版本不需要）
  const siteGrid = new THREE.GridHelper(2200, 110, 0x1d5f86, 0x0e2638);
  siteGrid.position.y = 0.12;
  siteGrid.material.transparent = true;
  siteGrid.material.opacity = 0.5;
  siteGrid.material.depthWrite = false;
  siteGrid.material.toneMapped = false;
  scene.add(siteGrid);

  // 3) 后期链：场景 → UnrealBloomPass 泛光 → 输出（linear→sRGB + 暗角）
  // 注意：渲染到 RenderTarget 时 three 不做 sRGB 编码，所以最后的输出 pass
  // 必须自己把线性值转换到 sRGB，否则整屏会发灰发暗。
  const DshOutputShader = {
    uniforms: {
      tDiffuse: { value: null },
      uVignette: { value: 0.4 },
      uTint: { value: new THREE.Color(0x0a1626) }
    },
    vertexShader: [
      'varying vec2 vUv;',
      'void main() {',
      '  vUv = uv;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D tDiffuse;',
      'uniform float uVignette;',
      'uniform vec3 uTint;',
      'varying vec2 vUv;',
      'void main() {',
      '  vec4 texel = texture2D(tDiffuse, vUv);',
      '  vec3 linear = max(texel.rgb, vec3(0.0));',
      '  vec3 low = linear * 12.92;',
      '  vec3 high = 1.055 * pow(linear, vec3(0.4166667)) - 0.055;',
      '  vec3 srgb = mix(low, high, step(vec3(0.0031308), linear));',
      '  float dist = distance(vUv, vec2(0.5));',
      '  float vignette = smoothstep(0.95, 0.16, dist);',
      '  srgb *= mix(1.0, vignette, uVignette);',
      '  srgb += uTint * (1.0 - vignette) * 0.3;',
      '  gl_FragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);',
      '}'
    ].join('\n')
  };

  const post = {
    enabled: false,
    composer: null,
    bloom: null,
    output: null,
    reason: null
  };

  function setupPostProcessing() {
    if (typeof THREE.EffectComposer !== 'function' || typeof THREE.UnrealBloomPass !== 'function') {
      throw new Error('缺少 EffectComposer / UnrealBloomPass（vendor/three/postprocessing）。');
    }
    const composer = new THREE.EffectComposer(renderer);
    // 泛光链很吃填充率，DPR 上限收到 1.5，肉眼几乎看不出差别但帧率明显更稳。
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    composer.setSize(window.innerWidth, window.innerHeight);

    composer.addPass(new THREE.RenderPass(scene, camera));

    const bloom = new THREE.UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      1.2,   // 强度（赛博模式目标值；明亮模式由 applyThemeProgress 压到 0）
      0.6,   // 扩散半径
      0.72   // 阈值：只有自发光管线 / 能量流 / 边缘线会越过
    );
    composer.addPass(bloom);

    const outputPass = new THREE.ShaderPass(DshOutputShader);
    outputPass.renderToScreen = true;
    composer.addPass(outputPass);

    post.composer = composer;
    post.bloom = bloom;
    post.output = outputPass;
    post.enabled = true;
    return composer;
  }

  try {
    setupPostProcessing();
  } catch (error) {
    post.reason = error && error.message ? error.message : String(error);
    console.warn('后期泛光不可用，已退回直接渲染：', error);
  }

  // 初始准备
  leaderLayer.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
  updatePlumeScale();
  measureLabels();
  updateLabelLayout();

  // 初始主题：明亮实景（state.theme 默认 light）。
  // 用 instant 直接对齐，避免首帧先闪一下暗场再渐变。
  applyTheme(state.theme, { instant: true });

  animate();

  // 调试/回归钩子：只读地暴露场景对象，方便在控制台或自动化截图脚本里
  // 检查环境贴图是否就绪、材质分组是否符合预期，不影响渲染逻辑。
  window.__plant3d = {
    scene,
    camera,
    renderer,
    controls,
    materials: M,
    environment,
    plumes,
    labelDebug() {
      const visible = [];
      labelItems.forEach((item) => {
        if (item.element.classList.contains('is-visible')) {
          visible.push({ id: item.def.id, rank: rankFor(item) });
        }
      });
      return visible;
    },
    state,
    // 全链路扩展：区域原点、实例化批次与 draw call 数，方便回归截图核对。
    districts: {
      layout: DISTRICT,
      substationRoot,
      factoryRoot,
      cityRoot,
      feederRoot,
      cityBatch,
      factoryBatch,
      feederCurves,
      junctionSpots,
      cityLightPlan,
      factoryLightPlan,
      cityBuildingCount: cityBodies.length,
      factoryBuildingCount: factoryBodies.length,
      chimneyCount: factoryChimneys.length,
      feederCount: feederRoutes.length
    },
    energyGridCurve,
    energyRoot,
    applyGridLoad(loadPercent) {
      applyGridLoad(THREE.MathUtils.clamp(loadPercent / 100, 0, 1));
      return loadPercent;
    },
    setOverview(on) {
      overviewOn = Boolean(on);
      updateToggleButton(overviewToggle, overviewOn);
      moveCameraTo(overviewOn ? OVERVIEW_VIEW : HOME_VIEW);
      return overviewOn;
    },
    // 主题钩子：截图 / 回归脚本可以 setTheme('cyber', true) 直接跳到目标主题不带动画。
    theme: themeState,
    setTheme(name, instant) {
      applyTheme(name, { instant: instant === true });
      return themeState.theme;
    },
    toggleTheme,
    // 随机抽查城市楼宇的亮灯状态，用来回归「负荷 50% → 城市熄灯」。
    cityLights() {
      if (!cityBatch || !cityBatch.lights) return [];
      const lights = cityBatch.lights.array;
      return cityLightPlan.map((entry, index) => ({
        cutoff: Number(entry.cutoff.toFixed(3)),
        light: Number(lights[index].toFixed(3))
      }));
    },
    stats() {
      let physical = 0;
      let standard = 0;
      Object.values(M).forEach((material) => {
        if (material && material.isMeshPhysicalMaterial) physical += 1;
        else if (material && material.isMeshStandardMaterial) standard += 1;
      });
      return {
        physicalMaterials: physical,
        standardMaterials: standard,
        environmentReady: environment.ready,
        environmentResolution: environment.resolution,
        background: `#${scene.background.getHexString()}`,
        fog: `#${scene.fog.color.getHexString()}`,
        exposure: renderer.toneMappingExposure,
        theme: themeState.theme,
        themeProgress: Number(themeState.progress.toFixed(3)),
        bloomStrength: post.bloom ? post.bloom.strength : null,
        gridVisible: siteGrid ? siteGrid.visible : null
      };
    }
  };
})();
