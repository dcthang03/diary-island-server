function list(value) {
  return value.split(',').map(item => item.trim())
}

function browserOrigin(value, deployed) {
  if (!URL.canParse(value)) throw Error('Invalid ALLOWED_ORIGINS')
  const url = new URL(value)
  const local = !deployed && url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if ((!local && url.protocol !== 'https:') ||
      (value !== url.origin && value !== url.origin + '/')) {
    throw Error('Invalid ALLOWED_ORIGINS')
  }
  return url.origin
}

export function runtime(env) {
  const deployed = env.RENDER === 'true'
  const rawPort = env.PORT ?? (deployed ? '' : '8080')
  if (!/^[1-9]\d{0,4}$/.test(rawPort) || Number(rawPort) > 65535) {
    throw Error('Invalid PORT')
  }
  const port = Number(rawPort)
  let hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port])
  if (deployed) {
    if (!/^https:\/\/[a-z0-9-]+\.onrender\.com\/?$/.test(env.RENDER_EXTERNAL_URL)) {
      throw Error('Invalid RENDER_EXTERNAL_URL')
    }
    hosts = new Set([new URL(env.RENDER_EXTERNAL_URL).host])
  }

  const origins = new Set(list(env.ALLOWED_ORIGINS ?? '').map(value => browserOrigin(value, deployed)))
  const url = (env.SUPABASE_URL ?? '').replace(/\/$/, '')
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY ?? ''
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw Error('Invalid SUPABASE_URL')
  if (!/^sb_publishable_[\w-]+$/.test(publishableKey)) throw Error('Invalid SUPABASE_PUBLISHABLE_KEY')

  const runtimeEmail = env.SUPABASE_RUNTIME_EMAIL ?? ''
  const runtimePassword = env.SUPABASE_RUNTIME_PASSWORD ?? ''
  if ((deployed || runtimeEmail || runtimePassword) &&
      (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(runtimeEmail) || runtimePassword.length < 20)) {
    throw Error('Invalid SupABASE runtime credentials')
  }
  const ids = env.MP_ALLOWED_USER_IDS ? list(env.MP_ALLOWED_USER_IDS.toLowerCase()) : []
  if (ids.some(id => !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id))) {
    throw Error('Invalid MP_ALLOWED_USER_IDS')
  }
  return {
    port, hosts, origins, bind: deployed ? '0.0.0.0' : '127.0.0.1',
    project: {url, publishableKey}, runtimeCredentials: {email:runtimeEmail,password:runtimePassword}, allowedUsers: new Set(ids)
  }
}
