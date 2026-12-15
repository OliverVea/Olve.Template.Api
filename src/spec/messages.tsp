import "@typespec/http";
import "@olivervea/typespec-csharp";
import "./errors.tsp";

using Http;
using Olve.CSharp;

namespace Service;

model Message {
  @format("uuid") id: string;
  text: string;

  /** When the message was created; it never changes, so the list orders by it (ties by id). */
  createdAt: utcDateTime;
}

/** The body for creating or updating a message. */
model MessageRequest {
  @minLength(1) @maxLength(280) text: string;
}

@route("/api/messages")
interface Messages {
  /** Messages, oldest first (by createdAt, ties by id). */
  @paged(#{ defaultLimit: 20, maxLimit: 100 })
  @get
  list(): Slice<Message> | BadRequest;

  @post create(@body body: MessageRequest): Message | BadRequest;

  @route("{id}")
  @put update(@format("uuid") @path id: string, @body body: MessageRequest): Message | BadRequest | NotFound;

  @route("{id}")
  @delete delete(@format("uuid") @path id: string): OkResponse | NotFound;
}
