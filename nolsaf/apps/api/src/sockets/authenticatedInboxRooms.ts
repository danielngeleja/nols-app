/** Room membership comes only from the server-verified socket identity. */
export function authenticatedInboxRooms(user: {id: number; role: string}): string[] {
  return user.role === "OWNER" ? [`user:${user.id}`, `owner:${user.id}`] : [`user:${user.id}`];
}
