const test = require('node:test')
const assert = require('node:assert/strict')
const {videoSource,createVideoPreview,coverURL} = require('../electron/video-preview.cjs')

test('rebuild public video URLs without sharing extra parameters',()=>{
  for(const s of ['youtu.be/abCD-123_45?t=5','www.youtube.com/watch?list=foo&v=abCD-123_45','m.youtube.com/shorts/abCD-123_45','youtube.com/live/abCD-123_45']){
    assert.equal(videoSource('https://'+s).canonical,'https://www.youtube.com/watch?v=abCD-123_45')
  }
  assert.equal(videoSource('https://player.vimeo.com/video/123').canonical,'https://vimeo.com/123')
  assert.equal(videoSource('https://dai.ly/x123456').canonical,'https://www.dailymotion.com/video/x123456')
  for(const s of ['youtube.com.evil.test/watch?v=abCD-123_45','a@youtu.be/abCD-123_45','vimeo.com:8080/123','vimeo.com/123/private','youtu.be/bad','localhost/123']){
    assert.equal(videoSource('https://'+s),undefined)
  }
  assert.equal(coverURL({service:'Vimeo'},'https://i.vimeocdn.com.evil.test/a'),undefined)
})

test('coalesce requests, ignore HTML, preserve original timestamps and bound cover size',async t=>{
  const requests=[]
  t.mock.method(global,'fetch',async(url,options)=>{
    requests.push(String(url))
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    if(requests.length===1)return Response.json({title:'Video',author_name:'Me',html:'<script>',thumbnail_url:'https://i.vimeocdn.com/video/1.jpg'})
    return new Response(new Uint8Array(524289),{headers:{'content-type':'image/jpeg'}})
  })
  const load=createVideoPreview()
  const url='https://vimeo.com/123#t=45'
  const [a,b]=await Promise.all([load(['https://example.test',url]),load(['https://vimeo.com/123'])])
  assert.deepEqual(a,{href:url,service:'Vimeo',title:'Video',author:'Me',image:''})
  assert.equal(b.href,'https://vimeo.com/123')
  assert.deepEqual(await load([url]),a)
  assert.equal(requests.length,2)
  assert.ok(!requests[0].includes('45'))
})
