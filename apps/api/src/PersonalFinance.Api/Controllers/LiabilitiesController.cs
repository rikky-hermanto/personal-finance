using MediatR;
using Microsoft.AspNetCore.Mvc;
using PersonalFinance.Application.Features.Liabilities;

namespace PersonalFinance.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class LiabilitiesController(IMediator mediator) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll() => Ok(await mediator.Send(new GetLiabilitiesQuery()));

    [HttpPost]
    public async Task<IActionResult> Create(CreateLiabilityCommand command) => Ok(await mediator.Send(command));

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, UpdateLiabilityCommand command)
    {
        var updated = await mediator.Send(command with { Id = id });
        return updated == null ? NotFound() : Ok(updated);
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id)
    {
        var deleted = await mediator.Send(new DeleteLiabilityCommand(id));
        return deleted ? Ok() : NotFound();
    }
}
