using Microsoft.Extensions.Time.Testing;
using Olve.Template.Api.Contract;
using Olve.Template.Api.Messages;
using Olve.Utilities.Ids;
using Olve.Utilities.Paginations;
using Olve.Utilities.Stores;
using Message = Olve.Template.Api.Messages.Message;

namespace Olve.Template.Api.UnitTests.Messages;

public class MessageHandlerTests
{
    private static readonly DateTimeOffset Start = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);

    private static Message Seed(EntityStore<Message> store, string text, DateTimeOffset? createdAt = null)
    {
        var message = new Message(Id.New<Message>(), text, createdAt ?? Start);
        store.Set(message);
        return message;
    }

    private static MessageRequest Body(string text) => new() { Text = text };

    [Test]
    public async Task List_AnswersTheSliceAtOffsetAndLimit()
    {
        var store = new EntityStore<Message>([]);
        Seed(store, "a", Start);
        Seed(store, "b", Start.AddMinutes(1));
        Seed(store, "c", Start.AddMinutes(2));
        var handler = new ListMessagesHandler(store);

        var result = await handler.HandleAsync(new MessagesListRequest(new OffsetPagination(1, 2)), CancellationToken.None);

        var slice = ((MessagesListResponse.Ok)result).Body;
        await Assert.That(slice.Items.Select(m => m.Text)).IsEquivalentTo(["b", "c"]);
        await Assert.That(slice.Offset).IsEqualTo(1);
        await Assert.That(slice.Limit).IsEqualTo(2);
        await Assert.That(slice.TotalCount).IsEqualTo(3);
    }

    [Test]
    public async Task List_OrdersOldestFirst_TiesById()
    {
        var store = new EntityStore<Message>([]);
        var newest = Seed(store, "newest", Start.AddMinutes(1));
        var tieA = Seed(store, "tie", Start);
        var tieB = Seed(store, "tie", Start);
        var handler = new ListMessagesHandler(store);

        var result = await handler.HandleAsync(new MessagesListRequest(new OffsetPagination(0, 10)), CancellationToken.None);

        Guid[] ties = [.. new[] { tieA, tieB }.Select(m => m.Id.Value.Value).Order()];
        Guid[] expected = [.. ties, newest.Id.Value.Value];
        var ids = ((MessagesListResponse.Ok)result).Body.Items.Select(m => m.Id);
        await Assert.That(string.Join(",", ids)).IsEqualTo(string.Join(",", expected));
    }

    [Test]
    public async Task Create_StoresMessageWithGeneratedId()
    {
        var store = new EntityStore<Message>([]);
        var handler = new CreateMessageHandler(store, new FakeTimeProvider(Start));

        var result = await handler.HandleAsync(new MessagesCreateRequest(Body("hello")), CancellationToken.None);

        var created = ((MessagesCreateResponse.Ok)result).Body;
        await Assert.That(created.Text).IsEqualTo("hello");
        await Assert.That(created.CreatedAt).IsEqualTo(Start);
        await Assert.That(store.List().Count).IsEqualTo(1);
    }

    [Test]
    public async Task Create_WhitespaceText_AnswersBadRequest()
    {
        var store = new EntityStore<Message>([]);
        var handler = new CreateMessageHandler(store, new FakeTimeProvider(Start));

        var result = await handler.HandleAsync(new MessagesCreateRequest(Body("   ")), CancellationToken.None);

        await Assert.That(result).IsTypeOf<MessagesCreateResponse.BadRequest>();
        await Assert.That(store.List().Count).IsEqualTo(0);
    }

    [Test]
    public async Task Update_ExistingMessage_ChangesText()
    {
        var store = new EntityStore<Message>([]);
        var existing = Seed(store, "before");
        var handler = new UpdateMessageHandler(store);

        var result = await handler.HandleAsync(new MessagesUpdateRequest(existing.Id.Value.Value, Body("after")), CancellationToken.None);

        await Assert.That(((MessagesUpdateResponse.Ok)result).Body.Text).IsEqualTo("after");
    }

    [Test]
    public async Task Update_MissingMessage_AnswersNotFound()
    {
        var store = new EntityStore<Message>([]);
        var handler = new UpdateMessageHandler(store);

        var result = await handler.HandleAsync(new MessagesUpdateRequest(Guid.NewGuid(), Body("x")), CancellationToken.None);

        await Assert.That(result).IsTypeOf<MessagesUpdateResponse.NotFound>();
    }

    [Test]
    public async Task Delete_ExistingMessage_Succeeds()
    {
        var store = new EntityStore<Message>([]);
        var existing = Seed(store, "bye");
        var handler = new DeleteMessageHandler(store);

        var result = await handler.HandleAsync(new MessagesDeleteRequest(existing.Id.Value.Value), CancellationToken.None);

        await Assert.That(result).IsTypeOf<MessagesDeleteResponse.Ok>();
        await Assert.That(store.Contains(existing.Id)).IsFalse();
    }

    [Test]
    public async Task Delete_MissingMessage_AnswersNotFound()
    {
        var store = new EntityStore<Message>([]);
        var handler = new DeleteMessageHandler(store);

        var result = await handler.HandleAsync(new MessagesDeleteRequest(Guid.NewGuid()), CancellationToken.None);

        await Assert.That(result).IsTypeOf<MessagesDeleteResponse.NotFound>();
    }
}
