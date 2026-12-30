import { cloudError } from './cloud-http.js';
import { handleSharingRoute } from './cloud-sharing.js';
import { handleLiveRoute } from './live.js';
import { handleWorkspaceRoute } from './cloud-workspace.js';

export async function handleCloudRequest(request: Request, path = new URL(request.url).pathname): Promise<Response> {
  try {
    if (path === '/api/mcp' || path === '/api/mcp/access' || path.startsWith('/api/mcp/upload/')) {
      return await (await import('./mcp.js')).handleMcp(request, path);
    }
    if (path.startsWith('/api/oauth/') || path.startsWith('/.well-known/')) {
      return await (await import('./oauth.js')).handleOAuth(request, path);
    }
    const liveResponse = await handleLiveRoute(request, path);
    if (liveResponse) return liveResponse;
    const workspaceResponse = await handleWorkspaceRoute(request, path);
    if (workspaceResponse) return workspaceResponse;
    const sharingResponse = await handleSharingRoute(request, path);
    if (sharingResponse) return sharingResponse;
    return cloudError('Ruta no encontrada.', 404);
  } catch (error) {
    console.error('[KNote cloud] Request failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
    return cloudError('No se pudo completar la operación en la nube.', 503);
  }
}
