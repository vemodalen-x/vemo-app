export type StudyMark = {
  kind:'box'|'line'|'light'; label:string;
  points:[number,number,number,number];
};
export type StudySetup = {view:'正面近景'|'高机位俯拍'|'近地平视'|'侧面平视'|'街道纵深';light?:'画面左侧'|'主体后方'|'两侧招牌'};
export type EditorialStudy = {
  id:string; title:string; image:string; author:string; credit:string; date?:string;
  source:string; rights:'CC0 1.0'|'CC BY-SA 4.0'|'Public Domain Mark 1.0';
  takeaway:string; composition:string; camera:string; lighting:string; color:string; exercise:string;
  marks:StudyMark[];
  setup?:StudySetup;
};
type SceneStudy = {id:string;name:string;summary:string;photos:EditorialStudy[]};
const commons=(file:string)=>'https://commons.wikimedia.org/wiki/File:'+file;
const master=(file:string)=>'/inspiration-studies/'+file+'.webp';
const real=(file:string)=>'/reference-photos/'+file+'.webp';
const met=(id:number)=>'https://www.metmuseum.org/art/collection/search/'+id;
const box=(label:string,...points:StudyMark['points']):StudyMark=>({kind:'box',label,points});
const line=(label:string,...points:StudyMark['points']):StudyMark=>({kind:'line',label,points});
const light=(label:string,...points:StudyMark['points']):StudyMark=>({kind:'light',label,points});

export const studyScenes: SceneStudy[] = [
  {id:'nature',name:'日间风景',summary:'用前景、引导线和远景建立纵深。',photos:[
    {id:'adams-tetons',title:'大提顿山脉与蛇河',image:master('adams-tetons'),author:'Ansel Adams',date:'1942',credit:'美国国家档案馆 · NARA 519904',source:commons('Adams_The_Tetons_and_the_Snake_River.jpg'),rights:'Public Domain Mark 1.0',
      takeaway:'亮色河道从画面下缘拐向远山，让视线自然穿过三层空间。',
      composition:'暗树作前景，弯曲河道连接中景，山峰与云层截住视线。',
      camera:'高于河道的广景视角，能同时看见河弯和远山。',
      lighting:'山脊、云隙和水面亮度分离，树丛仍保留纹理。单张画面无法确认太阳的方位。',
      color:'黑白画面靠明度分层。最亮的水面和云隙在大片暗林之间把视线串起来。',
      exercise:'先找能看见河弯的制高点，再左右移动，让河道指向远山。以亮云为参照检查高光。',
      marks:[line('河道下段',.71,.88,.42,.76),line('河道上段',.43,.75,.73,.56)]},
    {id:'meadow-day',title:'阳光下的开阔草地',image:real('meadow'),author:'RADIOACTIVE GORILLA69',credit:'Wikimedia Commons',source:commons('Meadow-shoreline.jpg'),rights:'CC0 1.0',
      takeaway:'近处草的纹理和远处地形的明暗带，把平缓的景色拉开。',
      composition:'把可触摸的草放在近处，把细节渐少的坡地留在画面上方。',
      camera:'站立或略低的广景。取景时让前景草有足够面积，把远地留在上部。',
      lighting:'草丛亮面和较暗的坡地形成层次，适合观察斜射光。',
      color:'暖草黄与低饱和绿接近。可以保留冷一点的暗部，让光不显得全图发黄。',
      exercise:'沿坡走一小段，找亮草带和暗坡交接的位置，再分别拍留天空和不留天空的版本。',
      marks:[line('亮草带',.14,.49,.84,.28)]},
  ]},
  {id:'city',name:'城市与建筑',summary:'用建筑的线、色块和重复元素组织街景。',photos:[
    {id:'sergee-city',title:'楼群之间的红砖与白楼',image:real('city'),author:'sergee bee',credit:'Wikimedia Commons / Unsplash 存档',source:commons('Urban_Cityscape_(Unsplash).jpg'),rights:'CC0 1.0',
      takeaway:'大块白色立面把街景分层，红砖楼成为上方清楚的色彩锚点。',
      composition:'前楼的水平线与后楼的竖线叠在一起，窗口重复但保留不同尺度。',
      camera:'从略高的位置看向楼群，画面重心靠立面分层建立。',
      lighting:'天空偏亮，楼体以漫射光为主，窗洞和立面间隙仍清楚。',
      color:'保留白楼的干净中性，红砖负责点色，避免把天空也推成高饱和蓝。',
      exercise:'先端平手机让一组立面水平线稳定，再移动一步，避开恰好贴住红砖轮廓的柱子。',
      marks:[box('红砖色块',.26,.16,.52,.34),line('白楼上缘',.10,.48,.87,.46)]},
    {id:'pablo-bridge',title:'俯瞰桥与河流',image:real('bridge-air'),author:'Pablo Garcia Saldaña',credit:'Wikimedia Commons / Unsplash 存档',source:commons('Top_view_of_a_bridge_over_a_river_(Unsplash).jpg'),rights:'CC0 1.0',
      takeaway:'细长桥面把松散的河岸纹理分成两块，形成清晰的方向。',
      composition:'桥面接近中轴，桥两边的泥水和树冠让对称结构依然有变化。',
      camera:'接近垂直俯看。适合在有护栏的合法高处练习俯拍结构。',
      lighting:'桥面与河岸的明度差比阴影方向更明显。',
      color:'灰桥、泥褐水面和深绿边缘各成一块，按色块关系处理即可。',
      exercise:'从天桥观察下方一条连续线，让它从画面两边贯穿。多留一侧空间比较是否更有张力。',
      marks:[line('桥面中轴',.52,.04,.54,.96)]},
  ]},
  {id:'portrait',name:'人像',summary:'先安排眼睛和轮廓，再看背景怎样衬托人物。',photos:[
    {id:'cameron-portrait',title:'Pomona',image:master('cameron-portrait'),author:'Julia Margaret Cameron',date:'1872',credit:'大都会艺术博物馆',source:met(270819),rights:'CC0 1.0',
      takeaway:'浅色衣料从深色叶片里浮出来，面部和手在竖幅中形成第二组视觉落点。',
      composition:'人物居中。眼睛靠上，手留在下部，周围枝叶收住边缘。',
      camera:'接近正面的中近景，保留肩、手和背景纹理，形成环境人像。',
      lighting:'领口和衣袖偏亮，脸上明暗过渡柔和。仅凭照片无法确认布光设备。',
      color:'历史印相呈暖褐。学习的是肤部、中间调衣料与深背景之间的明度层次。',
      exercise:'给模特找一片暗背景，让衣料与背景有明度差。排好脸与手的位置，再决定是否靠近。',
      setup:{view:'正面近景'},
      marks:[box('人物范围',.17,.16,.86,.91),box('面部落点',.32,.24,.69,.54)]},
    {id:'kelley-sunset',title:'夕阳前的侧脸轮廓',image:real('sea-sunset'),author:'Thomas Kelley',credit:'Wikimedia Commons / Unsplash 存档',source:commons('Ocean_Sunset_Silhouettes_(Unsplash).jpg'),rights:'CC0 1.0',
      takeaway:'一条干净的额头到下巴轮廓，就能让剪影成立。',
      composition:'侧脸转向画面较亮且开阔的一侧，人物肩部压住下边缘。',
      camera:'接近侧面的中近景，把脸的外轮廓放在亮背景最均匀的位置。',
      lighting:'脸部整体为暗轮廓，背景明亮，是可见的逆光效果。',
      color:'淡冷海面过渡到暖天空，让低饱和背景托住深色人物。',
      exercise:'先对天空测光，再微调人物侧脸角度，避免鼻尖与下巴的轮廓重叠。',
      setup:{view:'侧面平视',light:'主体后方'},
      marks:[box('侧脸轮廓',.30,.26,.65,.76),line('视线方向',.63,.50,.88,.50)]},
  ]},
  {id:'interior',name:'室内与暖光',summary:'用局部光照塑形，保留暗处和材质。',photos:[
    {id:'harasai-cafe',title:'咖啡馆的木桌',image:master('harasai-cafe'),author:'Kawin Harasai',date:'2016',credit:'Wikimedia Commons / Unsplash 存档',source:commons('Rustic_Cafe_Table_(Unsplash).jpg'),rights:'CC0 1.0',
      takeaway:'深色桌面让水果和点心像两个亮岛，手从下缘进入，画面有了动作。',
      composition:'餐盘在中心偏右，左上的水果和下方的手形成三点。餐叉和木勺填在三点之间。',
      camera:'高机位俯拍。桌面几乎铺满画面，保留木纹与物件之间的间距。',
      lighting:'盘沿、点心与手有方向性的明暗差，后方桌面落暗。可用窗边的一块侧光试拍。',
      color:'果皮和点心的暖黄红集中在小区域，杯口与暗桌留有冷一点的色彩。',
      exercise:'在窗旁把盘、水果和杯错摆成三角。举高手机从上往下拍，让手从画面下缘进入。',
      setup:{view:'高机位俯拍'},
      marks:[box('中心餐盘',.35,.31,.68,.84),line('水果与餐盘',.28,.23,.52,.58)]},
    {id:'cameron-herschel',title:'Sir John Herschel',image:master('cameron-interior'),author:'Julia Margaret Cameron',date:'1867',credit:'大都会艺术博物馆',source:met(282064),rights:'CC0 1.0',
      takeaway:'发丝和脸部是两道亮面，暗背景把观众的视线留在神情上。',
      composition:'几乎居中的头肩构图。衣服沉入暗部，亮发在外轮廓形成强调。',
      camera:'正面近景。大面积取脸让皱纹、眼窝与头发成为主要细节。',
      lighting:'画面左侧面颊和左上发丝偏亮，右侧更暗。左上侧来光是按可见亮暗作的推测。',
      color:'暖褐与深棕主要来自成品所呈现的调性。复拍时先还原明暗结构，再做暖调。',
      exercise:'找暗色墙面，让人坐在窗边。缓慢旋转脸部，直到背光侧眼窝仍有细节。',
      setup:{view:'正面近景',light:'画面左侧'},
      marks:[box('脸部',.32,.26,.72,.80),light('推测侧上光',.14,.20,.43,.45)]},
  ]},
  {id:'rain',name:'阴雨与蓝调',summary:'让湿路反光引导视线，并留住冷暖层次。',photos:[
    {id:'diemer-rain',title:'雨夜里的旧金山街道',image:real('street-rain'),author:'Todd Diemer',credit:'Wikimedia Commons',source:commons('Raining_street.jpg'),rights:'CC0 1.0',
      takeaway:'近处雨伞稳住画面，远处灯点和纵向反光提供运动感。',
      composition:'深色雨伞留在画面左侧，街道从右侧向里收，把留白变成行进方向。',
      camera:'在街边的行人高度观察湿路，向街道纵深取景。',
      lighting:'灯点在湿路拉出反射，左右亮度差帮助分开人物和背景。未能确认额外补光。',
      color:'以蓝灰作底，黄色和橙色店灯把暖色留给少量焦点。',
      exercise:'站在有遮挡的人行道上，先找一条连续反光，再等前景伞与最亮的灯点分开。',
      setup:{view:'街道纵深'},
      marks:[box('雨伞前景',.03,.17,.51,.91),line('湿路反光',.83,.93,.70,.45)]},
  ]},
  {id:'night',name:'夜景与灯光',summary:'先保护局部灯光，再用色温和高低亮面分层。',photos:[
    {id:'benz-shibuya',title:'东京涩谷夜景',image:master('benz-shibuya'),author:'Andre Benz',credit:'Wikimedia Commons / Unsplash 存档',source:commons('Shibuya_night_unsplash.jpg'),rights:'CC0 1.0',
      takeaway:'两边亮招牌形成狭长通道，深色人群把五颜六色的广告压回街景尺度。',
      composition:'两侧的楼和灯向中间收束。人群是一块低亮度前景，压住画幅底部。',
      camera:'接近街道方向的广景。取景时人群放低，才能保住招牌形成的外框。',
      lighting:'照明主要来自可见招牌。较暗人群与高亮字牌形成分区，招牌间也有不同明度。',
      color:'大面积冷蓝撑起环境，红牌与暖色字点出视觉重点。',
      exercise:'先对最亮的可读招牌测光，再把亮招牌分布到画面两边。等近处人群落在底部暗区。',
      setup:{view:'街道纵深',light:'两侧招牌'},
      marks:[line('左侧收束',.06,.19,.49,.74),line('右侧收束',.90,.18,.60,.75),box('暗部人群',.03,.73,.96,.97)]},
    {id:'osaka-dotonbori',title:'道顿堀的霓虹招牌',image:master('osaka-dotonbori'),author:'Tokumeigakarinoaoshima',date:'2012',credit:'Wikimedia Commons',source:commons('Neon_signs_in_Dotonbori_(night).JPG'),rights:'CC0 1.0',
      takeaway:'把无细节夜空保留成黑底，大招牌就像一组有节奏的色块。',
      composition:'亮招牌从左向右错落，中间偏右的大矩形是主要落点。',
      camera:'斜向看楼面，招牌大小各异。可以用稍低的机位保留夜空作背景。',
      lighting:'招牌自身发光，楼体大多留暗。留意红色通道可能比肉眼判断更早溢出。',
      color:'红、蓝、绿都有明确边界，纯黑边缘给高饱和颜色留出空间。',
      exercise:'手持试拍时先压住招牌亮度。在手机预览放大检查文字边缘，再决定是否加曝光。',
      marks:[box('主亮招牌',.31,.13,.55,.81)]},
  ]},
  {id:'pets',name:'宠物与动物',summary:'既看表情和眼睛，也观察动作的起落。',photos:[
    {id:'hunter-bulldog',title:'趴在地毯上的斗牛犬',image:real('dog'),author:'meredith hunter',credit:'Wikimedia Commons / Unsplash 存档',source:commons('Resting_bulldog_(Unsplash).jpg'),rights:'CC0 1.0',
      takeaway:'镜头贴近地面，狗的眼睛和前爪留在同一视觉层，左侧留给视线。',
      composition:'主体偏右，面部看向左侧留白。背景线条在主体背后，不抢占眼睛。',
      camera:'低机位，接近动物眼睛高度的中近景。',
      lighting:'浅色脸和头顶比较亮，眼窝仍有细节，亮毛在暗一点的背景前容易分辨。',
      color:'灰蓝地毯与浅暖毛发轻微分离。保留白毛纹理，肤毛边缘才不发脏。',
      exercise:'蹲到宠物眼睛附近，给它看的方向留出空间。把对焦点放在眼睛，等它自然停住。',
      setup:{view:'近地平视'},
      marks:[box('眼睛与前爪',.45,.19,.97,.85),line('视线留白',.48,.53,.16,.51)]},
    {id:'muybridge-motion',title:'Attitudes of Animals in Motion',image:master('muybridge-motion'),author:'Eadweard Muybridge',date:'1879，1881 年印制',credit:'大都会艺术博物馆',source:met(700109),rights:'CC0 1.0',
      takeaway:'同一方向、同一背景的连续照片，让观众看清步态里最有力量的一瞬。',
      composition:'网格中的动物尺度近似，视线可以逐格比较腿部姿态。',
      camera:'用稳定侧面机位和一致画幅比较连续动作。本页呈现历史印相版面。',
      lighting:'浅背景衬托深色轮廓，便于阅读腿部，不需要依赖颜色识别姿态。',
      color:'印相偏浅暖色，动物与背景的明度差是观察重点。',
      exercise:'让宠物沿开阔区域自然横向移动。用短连拍，挑轮廓舒展且前后腿分开的一张。',
      marks:[box('连续动作版面',.18,.20,.84,.75)]},
  ]},
  {id:'macro',name:'微距与花卉',summary:'用焦点和局部对比，把纹理从背景里提出来。',photos:[
    {id:'braun-flower',title:'Flower Study, Rose of Sharon',image:master('braun-botanical'),author:'Adolphe Braun',date:'约 1854',credit:'大都会艺术博物馆',source:met(265726),rights:'CC0 1.0',
      takeaway:'大大小小的浅花由枝条串在一起，既能近看纹理也能远看形状。',
      composition:'上方花朵抬起视觉重心，枝条往下聚拢，形成斜向节奏。',
      camera:'正对花枝的近景组织，让枝叶和花冠轮廓保持清楚。',
      lighting:'浅花瓣和深些的叶片分开，部分花瓣仍有透亮纹理。布光方式未知。',
      color:'暖棕印相把色相压到一组，主要靠明度辨识形状。',
      exercise:'让两三朵花错开高度，用干净背景观察枝条是否相互穿过。先对最靠前的花瓣对焦。',
      marks:[line('枝条节奏',.31,.78,.72,.20)]},
    {id:'priest-poppy',title:'罂粟花蕊微距',image:real('flower'),author:'Bryan Priest',credit:'Wikimedia Commons',source:commons('Poppy_in_macro.jpg'),rights:'CC BY-SA 4.0',
      takeaway:'星形花心是主角，外圈花丝把视线送回中心。',
      composition:'花蕊接近中心，暗花瓣封住边缘，短条状花药形成放射节奏。',
      camera:'接近正对花心的特写。让清晰面尽可能沿着花蕊展开。',
      lighting:'花心亮、外圈深，花药与背景分离。画面内无明确光源可识别。',
      color:'亮黄花药与暗紫红花瓣对比分明，处理时留住黄色纹理。',
      exercise:'先稳定手机，再微移到能看清花心纹理的角度。用手遮一点直射光试拍并比较高光。',
      marks:[box('花心',.33,.30,.70,.69)]},
  ]},
];

export const rightsPages = {
  'CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/',
  'Public Domain Mark 1.0':'https://creativecommons.org/publicdomain/mark/1.0/',
};
