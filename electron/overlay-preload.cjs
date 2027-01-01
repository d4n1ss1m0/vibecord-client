const {ipcRenderer}=require('electron')
ipcRenderer.on('overlay:render',(_event,data)=>{
  document.querySelector('#room').textContent=data.room
  const state=document.querySelector('#state')
  state.classList.toggle('muted',data.deaf||!data.mic)
  state.textContent=data.deaf?'Звук выкл.':data.mic?'Микр. вкл.':'Микр. выкл.'
  document.querySelector('main').replaceChildren(...data.names.map(name=>{
    const row=document.createElement('section')
    const avatar=document.createElement('b')
    avatar.textContent=Array.from(name)[0]?.toUpperCase()??''
    const label=document.createElement('span')
    label.textContent=name
    const bars=document.createElement('em')
    for(let i=0;i<3;i++)bars.append(document.createElement('i'))
    row.append(avatar,label,bars)
    return row
  }))
})
