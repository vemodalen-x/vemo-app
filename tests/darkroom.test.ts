import assert from 'node:assert/strict';
import {test} from 'node:test';
import {darkroomActive,darkroomFrame,neutralDarkroom,readDarkroom} from '../domain/darkroom';
import {baseRecipes,defaults} from '../domain/film';
import {filmColors,filmTexture,localColor,retouch,runColor,sceneColors,soften} from '../app/darkroom/pixels';
import {currentCube} from '../app/pixels';
import {gradeOf,moveHistory,readProjectBackup,sameGrade} from '../app/project-store';

function frame(width:number,height:number,shade:(x:number,y:number)=>number){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const v=shade(x,y);
    data.set([v,v,v,255],(y*width+x)*4);
  }
  return data;
}

test('the ordered workflow preserves no-op settings and validates geometry and import limits',()=>{
  assert.equal(darkroomActive(neutralDarkroom),false);
  const s=readDarkroom({rotate:90,ratio:'4:5',edge:1080,x:NaN,grain:42})!;
  assert.equal(s.rotate,12);
  assert.equal(s.x,.5);
  assert.deepEqual(darkroomFrame(3000,2000,s), {cropWidth:1600,cropHeight:2000,width:864,height:1080});
  assert.equal(darkroomFrame(600,300,{...neutralDarkroom,edge:2048}).width,600);
  assert.equal(darkroomFrame(3000,2000,s,720).height,720);
});

test('global film and scene settings affect the cube and silver density 100 is monochrome',()=>{
  const rgb=Uint8ClampedArray.of(160,110,77,255);
  const s={...neutralDarkroom,stock:'silver' as const,density:100,exposure:.35,paper:'pearl' as const};
  runColor(rgb,sceneColors(s));runColor(rgb,filmColors(s));
  assert.equal(rgb[0],rgb[1]);assert.equal(rgb[1],rgb[2]);
  const basic=currentCube(baseRecipes[0],defaults);
  assert.notEqual(currentCube(baseRecipes[0],defaults,s),basic);
  const withTextureOnly=currentCube(baseRecipes[0],defaults,{...neutralDarkroom,grain:100,halation:100});
  assert.deepEqual(withTextureOnly.split('\n').slice(6),basic.split('\n').slice(5));
});

test('grain is deterministic, spreads warm halation behind highlights, and leaves flat black clean',()=>{
  const raw=frame(128,64,x=>x>=60&&x<=68?250:25);
  const a=raw.slice(),b=raw.slice();
  filmTexture(a,128,64,{...neutralDarkroom,grain:42,halation:50});
  filmTexture(b,128,64,{...neutralDarkroom,grain:42,halation:50});
  assert.deepEqual(a,b);
  assert.notDeepEqual(a,raw);
  const halos=raw.slice();
  filmTexture(halos,128,64,{...neutralDarkroom,halation:100});
  const fringe=(32*128+57)*4;
  assert.ok(halos[fringe]>halos[fringe+2]);
  const black=frame(128,64,()=>0), blackBefore=black.slice();
  filmTexture(black,128,64,{...neutralDarkroom,halation:100});
  assert.deepEqual(black,blackBefore);
});

test('denoise attenuates small pixel variation, retouch and local exposure respect the region',()=>{
  const pixels=frame(64,48,(x,y)=>90+(x+y)%2*10);
  soften(pixels,64,48,{...neutralDarkroom,denoise:100},'noise');
  assert.ok(pixels[(21*64+21)*4]>90);
  const pictured=frame(100,60,x=>x>61?215:45);
  const s={...neutralDarkroom,radius:60,x:.30,y:.5,sampleX:.80,sampleY:.5,clone:100};
  retouch(pictured,100,60,s);
  assert.equal(pictured[(30*100+30)*4],215);
  assert.equal(pictured[0],45);
  localColor(pictured,100,60,{...s,brightness:-.6});
  assert.ok(pictured[(30*100+30)*4]<215);assert.equal(pictured[0],45);
});

test('project history and older JSON backups preserve the optional darkroom state',async()=>{
  const legacy=gradeOf(baseRecipes[0],defaults);
  const edited=gradeOf(baseRecipes[0],defaults,{...neutralDarkroom,grain:40,paper:'matte'});
  assert.ok(!sameGrade(legacy,edited));
  assert.equal(moveHistory({past:[legacy],future:[]},edited,'undo')?.grade.darkroom,undefined);
  const payload={version:1,image:'data:image/jpeg;base64,/9j/2Q==',project:{grade:edited,sourceName:'example.jpg'}};
  const read=await readProjectBackup(new File([JSON.stringify(payload)],'example.json'));
  assert.equal(read.project.grade.darkroom?.grain,40);
  assert.equal(read.project.grade.darkroom?.paper,'matte');
});
