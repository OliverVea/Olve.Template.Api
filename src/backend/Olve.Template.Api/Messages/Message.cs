using Olve.Utilities.Ids;
using Olve.Utilities.Lookup;

namespace Olve.Template.Api.Messages;

/// <summary>
/// A persisted message — the template's one end-to-end CRUD example. Implementing
/// <see cref="IHasId{TId}"/> with an <see cref="Id{T}"/> is what lets it live in an
/// <c>EntityStore&lt;Message&gt;</c>. <paramref name="CreatedAt"/> never changes, so the list pages
/// over it (ties broken by id).
/// </summary>
public sealed record Message(Id<Message> Id, string Text, DateTimeOffset CreatedAt) : IHasId<Id<Message>>;
