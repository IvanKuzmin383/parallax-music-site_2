// An explicit, same-origin handoff to a new tab. Do not copy the full mix to persistent storage.
export function offerMaster(file: File) {
  const id = crypto.randomUUID()
  const channel = new BroadcastChannel("parallax.master." + id)
  channel.onmessage = ({ data }) => { if (data === "request") channel.postMessage(file) }
  return { link: "/tools/release-check#mix-" + id, close: () => channel.close() }
}

export function receiveMaster(receive: (file: File | null) => void) {
  const id = /^#mix-([a-f0-9-]{36})$/i.exec(location.hash)?.[1]
  if (!id) return
  let channel: BroadcastChannel
  try {
    channel = new BroadcastChannel("parallax.master." + id)
  } catch {
    receive(null)
    return
  }
  const timer = window.setTimeout(() => { channel.close(); receive(null) }, 8000)
  function close() {
    clearTimeout(timer)
    channel.onmessage = null
    channel.close()
  }
  channel.onmessage = ({ data }) => {
    if (!(data instanceof File) || data.type !== "audio/wav") return
    close()
    history.replaceState(history.state, "", "#wav")
    receive(data)
  }
  channel.postMessage("request")
  return close
}
