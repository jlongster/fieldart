export interface BuiltinStudySource {
  id: string;
  title: string;
  source: string;
}

export const builtinStudySources: BuiltinStudySource[] = [
  {
    id: "gaussian-density",
    title: "Gaussian density",
    source: gaussianSource(),
  },
  {
    id: "recursive-subdivision",
    title: "Recursive subdivision",
    source: subdivisionSource(),
  },
  { id: "line-laboratory", title: "Parametric lines", source: lineSource() },
];

export function builtinStudyUrl(
  study: BuiltinStudySource,
  origin = "",
): string {
  let query = new URLSearchParams({
    source: encodeSource(study.source),
    name: study.title,
  });
  return `${origin}/?${query}`;
}

function gaussianSource() {
  return `import { art, contrast, defineArtwork, exponentialCoverage, gaussian, grain, line, randomFor, remap, ribbon, stippleBrush } from '@fieldnote/art'
export default defineArtwork({
  id:'gaussian-density',
  parameters:{
    seed:{type:'string',label:'Seed',description:'Stable text seed.',group:'Structure',default:'fieldnote-001'},
    barCount:{type:'integer',label:'Bars',description:'Number of horizontal regions.',group:'Structure',minimum:4,maximum:28,default:15,step:1,sweep:true},
    barWidth:{type:'number',label:'Bar width',description:'Average normalized bar width.',group:'Structure',minimum:0.4,maximum:0.82,default:0.7,step:0.01,sweep:true},
    barHeight:{type:'number',label:'Bar height',description:'Average normalized bar height.',group:'Structure',minimum:0.018,maximum:0.052,default:0.034,step:0.001,sweep:true},
    spread:{type:'number',label:'Fade length',description:'Gaussian standard deviation.',group:'Field & marks',minimum:0.08,maximum:0.32,default:0.18,step:0.01,sweep:true},
    density:{type:'number',label:'Peak density',description:'Saturation near dense edge.',group:'Field & marks',minimum:0.5,maximum:20,default:10,step:0.1,sweep:true},
    particleSize:{type:'number',label:'Dot size',description:'Radius multiplier.',group:'Field & marks',minimum:0.65,maximum:1.8,default:1,step:0.01,sweep:true},
    foreground:{type:'color',label:'Ink',description:'Stipple color.',group:'Paper & ink',default:'oklch(20.31% 0.0077 107.07)'},
    background:{type:'color',label:'Paper',description:'Paper color.',group:'Paper & ink',default:'oklch(94.57% 0.0259 92.40)'}
  },
  create({parameters,seed}){
    const bar=ribbon(line(),{width:1})
    return art().paper(parameters.background).repeat(bar,{count:parameters.barCount,attributes(instance){const r=randomFor(seed,'bar',instance.index,'layout');return{direction:r.boolean()?1:-1,width:parameters.barWidth*r.range(0.88,1.04),height:parameters.barHeight*r.range(0.9,1.1),offsetX:r.range(-0.08,0.08),offsetY:r.range(-0.006,0.006)}},transform(instance){return{translate:{x:instance.attributes.offsetX,y:remap(instance.t,[0,1],[-0.405,0.405])+instance.attributes.offsetY},scale:{x:instance.attributes.width,y:instance.attributes.height}}}}).brush(stippleBrush({candidatesPerArea:4000000,size:parameters.particleSize*0.0005,color:parameters.foreground,density(context){const d=context.instance.attributes.direction===1?context.path.t:1-context.path.t;return exponentialCoverage(parameters.density,gaussian(d,0,parameters.spread))}})).frame({center:{x:0,y:0},scale:1}).post(grain(0.006,1.5,17),contrast(1.015)).build({samples:720,seed})
  }
})`;
}

function subdivisionSource() {
  return `import { color, composeScene, defineArtwork, inset, mapAttributes, randomFor, rectangle, rectangleLayer, scene, subdivideRectangle } from '@fieldnote/art'
export default defineArtwork({id:'recursive-subdivision',parameters:{seed:{type:'string',label:'Seed',description:'Stable seed.',group:'Structure',default:'partition-001'},depth:{type:'integer',label:'Depth',description:'Maximum split depth.',group:'Structure',default:6,minimum:2,maximum:9,step:1,sweep:true},splitChance:{type:'number',label:'Split chance',description:'Split probability.',group:'Structure',default:0.82,minimum:0.35,maximum:1,step:0.01,sweep:true},balance:{type:'number',label:'Balance',description:'Centered splits.',group:'Structure',default:0.62,minimum:0.1,maximum:0.95,step:0.01,sweep:true},gap:{type:'number',label:'Gap',description:'Region spacing.',group:'Appearance',default:0.006,minimum:0,maximum:0.025,step:0.001,sweep:true},foreground:{type:'color',label:'Ink',description:'Primary color.',group:'Palette',default:'oklch(24.70% 0.0093 97.73)'},accent:{type:'color',label:'Accent',description:'Accent color.',group:'Palette',default:'oklch(59.27% 0.1480 34.53)'},background:{type:'color',label:'Paper',description:'Paper.',group:'Palette',default:'oklch(94.57% 0.0259 92.40)'}},create({parameters,seed}){let regions=subdivideRectangle(rectangle(-0.41,-0.41,0.82,0.82),{seed,maxDepth:parameters.depth,minimumWidth:0.008,minimumHeight:0.008,shouldSplit:e=>e.attributes.depth<2||/^root(?:\\.0)*$/.test(e.id)||randomFor(seed,e.id,'split').boolean(parameters.splitChance),splitRatio:(_e,v)=>0.5+(v-0.5)*0.42*(1-parameters.balance)*2});let styled=mapAttributes(inset(regions,parameters.gap/2),e=>({fill:randomFor(seed,e.id,'appearance').float()<0.2+e.attributes.depth*0.045?parameters.accent:parameters.foreground}));return composeScene(scene({background:parameters.background}),[{rectangles:rectangleLayer(styled,{color:e=>color(e.attributes.fill)})}])}})`;
}

function lineSource() {
  return `import { art, chromaticAberration, circle, contrast, defineArtwork, dither, grain, modifier, oscillate, roundBrush, spiral, sprayBrush, stackLines, transformLine, vignette, wave, zigzag } from '@fieldnote/art'
export default defineArtwork({id:'line-laboratory',parameters:{seed:{type:'string',label:'Seed',description:'Stable seed.',group:'Construction',default:'twirl-001'},turns:{type:'number',label:'Turns',description:'Guide turns.',group:'Placement',default:2,minimum:0,maximum:3,step:0.1,sweep:true},repetition:{type:'integer',label:'Repetitions',description:'Motif copies.',group:'Placement',default:18,minimum:0,maximum:40,step:1,sweep:true},radius:{type:'number',label:'Circle size',description:'Motif radius.',group:'Shape',default:0.105,minimum:0.03,maximum:0.25,step:0.005,sweep:true},zigzagWeight:{type:'number',label:'Zigzag weight',description:'Zigzag influence.',group:'Shape',default:0.65,minimum:0,maximum:2,step:0.01,sweep:true},ink:{type:'color',label:'Ink',description:'Primary color.',group:'Brush',default:'oklch(20.94% 0.0042 84.59)'},accent:{type:'color',label:'Accent',description:'Secondary color.',group:'Brush',default:'oklch(59.27% 0.1480 34.53)'},background:{type:'color',label:'Paper',description:'Paper.',group:'Post',default:'oklch(94.57% 0.0259 92.40)'}},create({parameters,seed}){let shape=stackLines(circle(parameters.radius),modifier(zigzag(0.18,9),{weight:parameters.zigzagWeight,size:0.105}),modifier(wave(0.12,5),{weight:0.18,size:0.105}));let guide=transformLine(spiral(p=>0.06+p.t*0.34,parameters.turns-0.5),{translate:{x:0,y:0}});return art().paper(parameters.background).frame({center:{x:0,y:0},scale:1.08}).repeat(shape,{count:parameters.repetition,along:guide,scale:p=>0.55+p.t*0.65,rotate:oscillate(2,0.35),align:true}).brush(roundBrush({size:p=>0.0012+Math.sin(p.t*Math.PI)*0.0018,spacing:p=>0.001+p.t*0.0015,color:p=>p.t<0.55?parameters.ink:parameters.accent,opacity:p=>0.55+Math.sin(p.t*Math.PI)*0.4,jitter:0.0008}),sprayBrush({size:0.00055,density:p=>1+Math.round(Math.sin(p.t*Math.PI)*3),spread:p=>0.003+p.t*0.01,color:parameters.accent,opacity:p=>0.08+p.t*0.18})).post(grain(0.025,1.5,17),chromaticAberration(0.0012,Math.PI/8),dither(0.18,1),contrast(1.06),vignette(0.08,0.5)).build({samples:720,seed})}})`;
}

/**
 * The only baked-in artwork: an empty scene. `scene()` supplies the renderer's
 * default background, so no colors are hardcoded here. Everything else the app
 * shows arrives compressed in the URL.
 */
export const blankStudySource = `import { defineArtwork, scene } from '@fieldnote/art'

export default defineArtwork({
  id: 'untitled-study',
  parameters: {},
  create() {
    return scene()
  },
})`;

export function blankStudyUrl(origin = ""): string {
  let query = new URLSearchParams({
    source: encodeSource(blankStudySource),
    name: "Untitled study",
  });
  return `${origin}/?${query}`;
}

import { encodeSource } from "./source-codec.ts";
