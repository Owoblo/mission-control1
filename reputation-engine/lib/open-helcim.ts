type HelcimWindow = Window & {
  appendHelcimPayIframe?:(token:string)=>void
  removeHelcimPayIframe?:()=>void
}
const origin='https://secure.helcim.app'

export async function openHelcim(token:string) {
  const host=window as HelcimWindow
  if (!host.appendHelcimPayIframe) {
    await new Promise<void>((resolve,reject)=>{
      const script=document.createElement('script')
      script.src=origin+'/helcim-pay/services/start.js'
      script.referrerPolicy='origin'
      const fail=()=>{script.remove();reject(new Error('Cannot load Helcim. Refresh your quote and try again.'))}
      const timer=window.setTimeout(fail,15000)
      script.onload=()=>{clearTimeout(timer);resolve()}
      script.onerror=()=>{clearTimeout(timer);fail()}
      document.head.appendChild(script)
    })
  }
  if (!host.appendHelcimPayIframe) throw new Error('Helcim checkout could not load.')
  return new Promise<boolean>((resolve,reject)=>{
    function cleanup() {
      window.removeEventListener('message',onMessage)
      window.removeEventListener('pagehide',cleanup)
      host.removeHelcimPayIframe?.()
    }
    function onMessage(event:MessageEvent) {
      const frame=document.getElementById('helcimPayIframe') as HTMLIFrameElement|null
      if (event.origin!==origin || (frame && event.source!==frame.contentWindow) ||
          event.data?.eventName!=='helcim-pay-js-'+token) return
      const status=event.data.eventStatus
      // Only the server's authenticated Helcim lookup confirms a payment.
      if (status==='SUCCESS' || status==='HIDE') {
        resolve(status==='SUCCESS')
        cleanup()
      }
    }
    window.addEventListener('message',onMessage)
    window.addEventListener('pagehide',cleanup)
    try {host.appendHelcimPayIframe!(token)} catch(error){cleanup();reject(error)}
  })
}
